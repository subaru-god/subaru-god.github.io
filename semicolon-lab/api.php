<?php
//eclare(strict_types=1);

$baseDir = realpath(__DIR__);
if ($baseDir === false) {
    http_response_code(500);
    exit('ベースディレクトリを解決できませんでした。');
}

// 編集対象は quest.json のみに固定
$targetFile    = $baseDir . DIRECTORY_SEPARATOR . 'quest.json';
$lockFile      = $baseDir . DIRECTORY_SEPARATOR . '.quest_lock.json';
$backupFile    = $baseDir . DIRECTORY_SEPARATOR . '.quest_backups.json'; // バックアップ集約ファイル
$legacyBakDir  = $baseDir . DIRECTORY_SEPARATOR . '.quest_backups';      // 旧個別bakディレクトリ
$chatFile      = $baseDir . DIRECTORY_SEPARATOR . '.quest_chat.json';    // 編集者チャットログ
$timelineFile  = $baseDir . DIRECTORY_SEPARATOR . '.quest_timeline.json';// 保存・復元などのタイムラインログ
$lockTtlSec    = 20;   // 一定時間（20秒）接続が確認できなければ同時編集者として認めない
$maxBackupKeep = 200;  // 1ファイルに保持する最大バックアップ件数
$maxChatKeep   = 120;  // チャット履歴の最大保持件数
$maxTlKeep     = 200;  // タイムライン履歴の最大保持件数

function get_voice_presets(): array
{
    return [
        ['name' => 'ナレーション', 'model' => '花音', 'style' => 'ノーマル'],
        ['name' => '勇者', 'model' => 'まお', 'style' => 'ノーマル'],
        ['name' => '母', 'model' => 'コハク', 'style' => 'ノーマル'],
        ['name' => '父', 'model' => '澤原 玄二郎', 'style' => 'ノーマル'],
        ['name' => '長老', 'model' => 'ろてじん', 'style' => 'ノーマル'],
        ['name' => '魔王', 'model' => '阿井田 茂', 'style' => 'Shout'],
        ['name' => 'ボス', 'model' => '阿井田 茂', 'style' => 'ノーマル'],
        ['name' => '村人', 'model' => 'コハク', 'style' => 'ノーマル'],
    ];
}

function get_dsl_commands(): array
{
    return [
        'ECHO',
        'VOICE',
        'VOICE_PARTS',
        'PRINT',
        'SHOW_INFO',
        'CLS',
        'SE',
        'BGM',
        'BATTLE',
        'BOSS',
        'SET_STATE',
        'RESET_KILL',
        'ADD_MONEY',
        'ADD_EXP',
        'GIVE_ITEM',
        'GIVE_WEAPON',
        'REMOVE_WEAPON',
        'GIVE_MAGIC',
        'SET_SP',
        'HEAL_FULL',
        'ASK_ACCEPT',
        'IF_ACCEPTED',
        'IF_STATE',
        'IF_KILL_REQUIRED',
        'IF_KILL',
        'IF_ITEM',
        'IF_WEAPON',
        'IF_MONEY',
        'IF_SP',
        'IF_RESULT',
        'ELSE',
        'ENDIF',
        'END',
    ];
}

function normalize_and_validate_quests(array $inputQuests): array
{
    $normalized = [];
    $seenIds = [];

    foreach ($inputQuests as $idx => $q) {
        if (!is_array($q)) {
            return ['ok' => false, 'error' => 'クエスト #' . ($idx + 1) . ' の形式が不正です。'];
        }

        $id = filter_var($q['id'] ?? null, FILTER_VALIDATE_INT);
        if ($id === false || $id < 0 || $id >= 100) {
            return ['ok' => false, 'error' => 'クエストIDは 0?99 の整数で指定してください（対象: ' . ($idx + 1) . '番目）。'];
        }
        if (isset($seenIds[$id])) {
            return ['ok' => false, 'error' => "クエストID {$id} が重複しています。"];
        }
        $seenIds[$id] = true;

        $killReq = filter_var($q['kill_requirement'] ?? 0, FILTER_VALIDATE_INT);
        if ($killReq === false || $killReq < 0) {
            return ['ok' => false, 'error' => "クエストID {$id} の必要討伐数は0以上の整数を指定してください。"];
        }

        $enemyIdsRaw = $q['kill_enemy_ids'] ?? [];
        if (!is_array($enemyIdsRaw)) {
            return ['ok' => false, 'error' => "クエストID {$id} の対象敵IDリストが不正です。"];
        }
        $enemyIds = [];
        foreach ($enemyIdsRaw as $eid) {
            $parsedEid = filter_var($eid, FILTER_VALIDATE_INT);
            if ($parsedEid === false || $parsedEid < 0) {
                return ['ok' => false, 'error' => "クエストID {$id} の敵IDに不正な値が含まれています。"];
            }
            $enemyIds[] = $parsedEid;
        }

        $killName = trim((string)($q['kill_name'] ?? ''));
        if ($killReq > 0 && (count($enemyIds) === 0 || $killName === '')) {
            return ['ok' => false, 'error' => "クエストID {$id}: kill_requirement > 0 の場合、kill_enemy_ids と kill_name は必須です。"];
        }

        $scriptRaw = $q['script'] ?? [];
        if (!is_array($scriptRaw)) {
            return ['ok' => false, 'error' => "クエストID {$id} の script は配列である必要があります。"];
        }
        if (count($scriptRaw) > 128) {
            return ['ok' => false, 'error' => "クエストID {$id} の script 行数が上限（128行）を超えています。"];
        }

        $scriptLines = [];
        foreach ($scriptRaw as $line) {
            $strLine = str_replace(["\r\n", "\r"], '', (string)$line);
            if (mb_strlen($strLine, 'UTF-8') > 500) {
                return ['ok' => false, 'error' => "クエストID {$id} に長すぎるスクリプト行があります。"];
            }
            $scriptLines[] = $strLine;
        }

        $normalized[] = [
            'id' => $id,
            'title' => (string)($q['title'] ?? ''),
            'client' => (string)($q['client'] ?? ''),
            'description' => (string)($q['description'] ?? ''),
            'condition' => (string)($q['condition'] ?? ''),
            'reward' => (string)($q['reward'] ?? ''),
            'kill_requirement' => $killReq,
            'kill_enemy_ids' => $enemyIds,
            'kill_name' => $killName,
            'script' => $scriptLines,
        ];
    }

    usort($normalized, static fn(array $a, array $b): int => $a['id'] <=> $b['id']);

    return ['ok' => true, 'quests' => $normalized];
}

function sanitize_client_id(string $id): string {
    return preg_replace('/[^A-Za-z0-9_-]/', '', $id) ?: '';
}

function sanitize_user_name(string $name): string {
    $clean = mb_substr(trim($name), 0, 24);
    return $clean !== '' ? $clean : 'ゲスト';
}

function sanitize_chat_text(string $text): string {
    $normalized = str_replace(["\r\n", "\r"], "\n", $text);
    $trimmed = trim($normalized);
    return mb_substr($trimmed, 0, 500);
}

function get_cookie_path(): string {
    $reqUri = (string)($_SERVER['REQUEST_URI'] ?? '/');
    $pathOnly = (string)(parse_url($reqUri, PHP_URL_PATH) ?: '/');
    $dir = rtrim(str_replace('\\', '/', dirname($pathOnly)), '/');
    return ($dir === '' ? '/' : $dir . '/');
}

function set_editor_cookies(string $clientId, string $userName): void {
    $expire = time() + 60 * 60 * 24 * 30;
    $opts = [
        'expires'  => $expire,
        'path'     => get_cookie_path(),
        'httponly' => false,
        'samesite' => 'Lax',
    ];
    if ($clientId !== '') {
        @setcookie('quest_editor_client_id', $clientId, $opts);
    }
    @setcookie('quest_editor_user_name', $userName, $opts);
}

function get_file_meta(string $path): array {
    if (!file_exists($path)) {
        return ['exists' => false, 'mtime' => 0, 'hash' => '', 'size' => 0];
    }
    $raw = @file_get_contents($path);
    $mtime = (int)(@filemtime($path) ?: 0);
    return [
        'exists' => true,
        'mtime'  => $mtime,
        'hash'   => $raw === false ? '' : sha1($raw),
        'size'   => $raw === false ? 0 : strlen($raw),
    ];
}

/**
 * 2つのテキスト間の差分行数（LCSベース）を算出
 */
function compute_diff_stats(string $oldText, string $newText): array {
    $oldLines = $oldText === '' ? [] : explode("\n", str_replace(["\r\n", "\r"], "\n", $oldText));
    $newLines = $newText === '' ? [] : explode("\n", str_replace(["\r\n", "\r"], "\n", $newText));

    $m = count($oldLines);
    $n = count($newLines);

    if ($m * $n > 250000) {
        $oldSet = array_count_values($oldLines);
        $newSet = array_count_values($newLines);
        $added = 0;
        $removed = 0;
        foreach ($newSet as $line => $cnt) {
            $prevCnt = $oldSet[$line] ?? 0;
            if ($cnt > $prevCnt) $added += ($cnt - $prevCnt);
        }
        foreach ($oldSet as $line => $cnt) {
            $nextCnt = $newSet[$line] ?? 0;
            if ($cnt > $nextCnt) $removed += ($cnt - $nextCnt);
        }
        return ['added' => $added, 'removed' => $removed];
    }

    $dp = array_fill(0, $m + 1, array_fill(0, $n + 1, 0));
    for ($i = $m - 1; $i >= 0; $i--) {
        for ($j = $n - 1; $j >= 0; $j--) {
            if ($oldLines[$i] === $newLines[$j]) {
                $dp[$i][$j] = $dp[$i + 1][$j + 1] + 1;
            } else {
                $dp[$i][$j] = max($dp[$i + 1][$j], $dp[$i][$j + 1]);
            }
        }
    }

    $lcs = $dp[0][0];
    return [
        'added'   => max(0, $n - $lcs),
        'removed' => max(0, $m - $lcs),
    ];
}

function read_active_locks(string $lockFile, int $ttl): array {
    if (!file_exists($lockFile)) {
        return [];
    }
    $raw = @file_get_contents($lockFile);
    $data = json_decode($raw ?: '[]', true);
    if (!is_array($data)) {
        return [];
    }
    $now = time();
    $active = [];
    foreach ($data as $entry) {
        if (!is_array($entry)) continue;
        $lastSeen = (int)($entry['last_seen'] ?? 0);
        if ($lastSeen > 0 && ($now - $lastSeen) <= $ttl) {
            $active[] = [
                'client_id' => sanitize_client_id((string)($entry['client_id'] ?? '')),
                'user_name' => sanitize_user_name((string)($entry['user_name'] ?? 'ゲスト')),
                'last_seen' => $lastSeen,
            ];
        }
    }
    return $active;
}

function write_locks(string $lockFile, array $locks): void {
    @file_put_contents(
        $lockFile,
        json_encode(array_values($locks), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT),
        LOCK_EX
    );
}

function read_chat_messages(string $chatFile): array {
    if (!file_exists($chatFile)) {
        return [];
    }
    $raw = @file_get_contents($chatFile);
    $data = json_decode($raw ?: '[]', true);
    return is_array($data) ? array_values($data) : [];
}

function append_chat_message(
    string $chatFile,
    string $userName,
    string $clientId,
    string $text,
    ?int $questId = null,
    int $maxKeep = 120
): ?array {
    $cleanText = sanitize_chat_text($text);
    if ($cleanText === '') {
        return null;
    }

    $fp = @fopen($chatFile, 'c+');
    if ($fp === false) {
        return null;
    }

    flock($fp, LOCK_EX);
    $raw = stream_get_contents($fp);
    $list = json_decode($raw ?: '[]', true);
    if (!is_array($list)) {
        $list = [];
    }

    $lastSeq = 0;
    if (!empty($list)) {
        $lastItem = end($list);
        $lastSeq = (int)($lastItem['seq'] ?? count($list));
    }

    $now = time();
    $msg = [
        'seq'       => $lastSeq + 1,
        'id'        => $now . '_' . substr(bin2hex(random_bytes(3)), 0, 6),
        'type'      => 'user',
        'user_name' => sanitize_user_name($userName),
        'client_id' => sanitize_client_id($clientId),
        'quest_id'  => $questId,
        'text'      => $cleanText,
        'sent_at'   => date('H:i:s', $now),
        'timestamp' => $now,
        'edited_at' => null,
        'deleted'   => false,
    ];

    $list[] = $msg;
    if (count($list) > $maxKeep) {
        $list = array_slice($list, -$maxKeep);
    }

    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode(array_values($list), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);

    return $msg;
}

function edit_chat_message(string $chatFile, string $msgId, string $newText, string $clientId): ?array {
    $cleanText = sanitize_chat_text($newText);
    if ($msgId === '' || $cleanText === '') {
        return null;
    }

    $fp = @fopen($chatFile, 'c+');
    if ($fp === false) {
        return null;
    }

    flock($fp, LOCK_EX);
    $raw = stream_get_contents($fp);
    $list = json_decode($raw ?: '[]', true);
    if (!is_array($list)) {
        $list = [];
    }

    $lastSeq = 0;
    foreach ($list as $item) {
        $lastSeq = max($lastSeq, (int)($item['seq'] ?? 0));
    }

    $updatedMsg = null;
    $now = time();
    foreach ($list as &$item) {
        if (!is_array($item) || (string)($item['id'] ?? '') !== $msgId) continue;
        if (!empty($item['deleted'])) {
            flock($fp, LOCK_UN);
            fclose($fp);
            return null;
        }
        $item['text'] = $cleanText;
        $item['edited_at'] = date('H:i:s', $now);
        $item['seq'] = $lastSeq + 1;
        $updatedMsg = $item;
        break;
    }
    unset($item);

    if ($updatedMsg !== null) {
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode(array_values($list), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
        fflush($fp);
    }

    flock($fp, LOCK_UN);
    fclose($fp);
    return $updatedMsg;
}

function delete_chat_message(string $chatFile, string $msgId): ?array {
    if ($msgId === '') {
        return null;
    }

    $fp = @fopen($chatFile, 'c+');
    if ($fp === false) {
        return null;
    }

    flock($fp, LOCK_EX);
    $raw = stream_get_contents($fp);
    $list = json_decode($raw ?: '[]', true);
    if (!is_array($list)) {
        $list = [];
    }

    $lastSeq = 0;
    foreach ($list as $item) {
        $lastSeq = max($lastSeq, (int)($item['seq'] ?? 0));
    }

    $deletedMsg = null;
    $now = time();
    foreach ($list as &$item) {
        if (!is_array($item) || (string)($item['id'] ?? '') !== $msgId) continue;
        $item['deleted'] = true;
        $item['text'] = '';
        $item['deleted_at'] = date('H:i:s', $now);
        $item['seq'] = $lastSeq + 1;
        $deletedMsg = $item;
        break;
    }
    unset($item);

    if ($deletedMsg !== null) {
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode(array_values($list), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
        fflush($fp);
    }

    flock($fp, LOCK_UN);
    fclose($fp);
    return $deletedMsg;
}

function read_timeline_events(string $timelineFile): array {
    if (!file_exists($timelineFile)) {
        return [];
    }
    $raw = @file_get_contents($timelineFile);
    $data = json_decode($raw ?: '[]', true);
    if (!is_array($data)) {
        return [];
    }
    usort($data, static function ($a, $b) {
        $ta = (int)($a['timestamp'] ?? 0);
        $tb = (int)($b['timestamp'] ?? 0);
        if ($tb !== $ta) return $tb <=> $ta;
        return ((int)($b['seq'] ?? 0)) <=> ((int)($a['seq'] ?? 0));
    });
    return array_values($data);
}

function append_timeline_event(
    string $timelineFile,
    string $category,
    string $userName,
    string $clientId,
    string $text,
    array $meta = [],
    int $maxKeep = 200
): void {
    $cleanText = sanitize_chat_text($text);
    if ($cleanText === '') return;

    $fp = @fopen($timelineFile, 'c+');
    if ($fp === false) return;

    flock($fp, LOCK_EX);
    $raw = stream_get_contents($fp);
    $list = json_decode($raw ?: '[]', true);
    if (!is_array($list)) {
        $list = [];
    }

    $lastSeq = 0;
    foreach ($list as $item) {
        $lastSeq = max($lastSeq, (int)($item['seq'] ?? 0));
    }

    $now = time();
    $list[] = [
        'seq'        => $lastSeq + 1,
        'id'         => $now . '_' . substr(bin2hex(random_bytes(3)), 0, 6),
        'category'   => $category,
        'user_name'  => sanitize_user_name($userName),
        'client_id'  => sanitize_client_id($clientId),
        'text'       => $cleanText,
        'meta'       => $meta,
        'time_str'   => date('Y-m-d H:i:s', $now),
        'timestamp'  => $now,
    ];

    if (count($list) > $maxKeep) {
        $list = array_slice($list, -$maxKeep);
    }

    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode(array_values($list), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);
}

function read_backup_records(string $backupFile, string $legacyBakDir = ''): array {
    $records = [];
    if (file_exists($backupFile)) {
        $raw = @file_get_contents($backupFile);
        $decoded = json_decode($raw ?: '{}', true);
        if (is_array($decoded)) {
            if (isset($decoded['backups']) && is_array($decoded['backups'])) {
                $records = $decoded['backups'];
            } elseif (array_is_list($decoded)) {
                $records = $decoded;
            }
        }
    }

    if ($legacyBakDir !== '' && is_dir($legacyBakDir)) {
        $existingIds = [];
        foreach ($records as $r) {
            if (isset($r['id'])) $existingIds[(string)$r['id']] = true;
        }
        $files = @glob($legacyBakDir . DIRECTORY_SEPARATOR . 'quest.json.*.bak') ?: [];
        foreach ($files as $f) {
            $base = basename($f);
            $legacyId = 'legacy_' . $base;
            if (isset($existingIds[$legacyId])) continue;

            $savedAt = date('Y-m-d H:i:s', (int)(@filemtime($f) ?: time()));
            $user = '不明';
            if (preg_match('/^quest\.json\.(\d{8})_(\d{6})\.(.+)\.bak$/', $base, $m)) {
                $dt = \DateTime::createFromFormat('YmdHis', $m[1] . $m[2]);
                if ($dt) $savedAt = $dt->format('Y-m-d H:i:s');
                $user = $m[3];
            }
            $content = @file_get_contents($f);
            if ($content !== false) {
                $records[] = [
                    'id'          => $legacyId,
                    'saved_at'    => $savedAt,
                    'timestamp'   => strtotime($savedAt) ?: (int)@filemtime($f),
                    'user_name'   => sanitize_user_name($user),
                    'client_id'   => '',
                    'hash'        => sha1($content),
                    'parent_hash' => '',
                    'diff_stats'  => ['added' => 0, 'removed' => 0],
                    'size'        => strlen($content),
                    'content'     => $content,
                ];
            }
        }
    }

    usort($records, static function ($a, $b) {
        $ta = (int)($a['timestamp'] ?? strtotime((string)($a['saved_at'] ?? '')) ?: 0);
        $tb = (int)($b['timestamp'] ?? strtotime((string)($b['saved_at'] ?? '')) ?: 0);
        return $tb <=> $ta;
    });

    return $records;
}

/**
 * Git方式のバックアップレコード（ハッシュ・親ハッシュ・差分行数）を追記保存
 */
function append_backup_record(
    string $backupFile,
    string $legacyBakDir,
    string $targetFile,
    string $userName,
    string $clientId,
    int $maxKeep = 200,
    string $reason = 'save'
): bool {
    if (!file_exists($targetFile)) {
        return false;
    }
    $prevContent = @file_get_contents($targetFile);
    if ($prevContent === false) {
        return false;
    }

    $records = read_backup_records($backupFile, $legacyBakDir);
    $now = time();
    $cleanUser = sanitize_user_name($userName);
    $cleanCid  = sanitize_client_id($clientId);
    $newHash   = sha1($prevContent);

    $parentRecord = !empty($records) ? $records[0] : null;
    $parentHash   = $parentRecord ? (string)($parentRecord['hash'] ?? '') : '';
    $parentText   = $parentRecord ? (string)($parentRecord['content'] ?? '') : '';
    $diffStats    = $parentRecord
        ? compute_diff_stats($parentText, $prevContent)
        : ['added' => substr_count($prevContent, "\n") + 1, 'removed' => 0];

    $newEntry = [
        'id'          => date('Ymd_His', $now) . '_' . substr(bin2hex(random_bytes(3)), 0, 6),
        'saved_at'    => date('Y-m-d H:i:s', $now),
        'timestamp'   => $now,
        'user_name'   => $cleanUser,
        'client_id'   => $cleanCid,
        'reason'      => $reason,
        'hash'        => $newHash,
        'parent_hash' => $parentHash,
        'diff_stats'  => $diffStats,
        'size'        => strlen($prevContent),
        'content'     => $prevContent,
    ];

    array_unshift($records, $newEntry);
    if (count($records) > $maxKeep) {
        $records = array_slice($records, 0, $maxKeep);
    }

    $userSummary = [];
    foreach ($records as $rec) {
        $u = (string)($rec['user_name'] ?? 'ゲスト');
        if (!isset($userSummary[$u])) {
            $userSummary[$u] = [
                'count'         => 0,
                'last_saved_at' => (string)($rec['saved_at'] ?? ''),
            ];
        }
        $userSummary[$u]['count']++;
    }

    $payload = [
        'updated_at'    => date('Y-m-d H:i:s', $now),
        'total_count'   => count($records),
        'users_summary' => $userSummary,
        'backups'       => array_values($records),
    ];

    $written = @file_put_contents(
        $backupFile,
        json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT),
        LOCK_EX
    );

    return $written !== false;
}

function default_quest_json_template(): string {
    $sample = [
        'quests' => [
            [
                'id' => 1,
                'title' => 'はじめての依頼',
                'client' => '村長',
                'description' => '村の近くでモンスターを3体倒してほしい。',
                'condition' => '討伐数 3体達成',
                'reward' => '100G / 経験値 50',
                'kill_requirement' => 3,
                'kill_enemy_ids' => [1],
                'kill_name' => 'スライム討伐数',
                'script' => [
                    'IF_STATE 0',
                    '  SHOW_INFO',
                    '  ASK_ACCEPT 依頼を引き受けた！討伐数は {KILL} 体だ。|また気が向いたら声をかけてくれ。',
                    '  IF_ACCEPTED',
                    '    VOICE 村人 頼もしいぞ！',
                    '  ENDIF',
                    'ENDIF',
                    'IF_STATE 1',
                    '  IF_KILL_REQUIRED',
                    '    VOICE 村人 よくやった！討伐達成だ。',
                    '    ADD_MONEY 100',
                    '    ADD_EXP 50',
                    '    SET_STATE 2',
                    '  ELSE',
                    '    VOICE_PARTS 村人 現在の討伐数は {KILL}/{KILL_REQUIRED} 体。あと {REMAINING_KILLS} 体だ！',
                    '  ENDIF',
                    'ENDIF',
                    'IF_STATE 2',
                    '  VOICE 村人 この依頼はすでに完了しているぞ。',
                    'ENDIF',
                    'END'
                ]
            ]
        ]
    ];
    return json_encode($sample, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n";
}

header('Content-Type: application/json; charset=UTF-8');

$rawInputBody = ($_SERVER['REQUEST_METHOD'] === 'POST') ? (string)(file_get_contents('php://input') ?: '') : '';
$decodedBody = json_decode($rawInputBody, true);
if (!is_array($decodedBody)) {
    $decodedBody = [];
}

$api = (string)($_GET['api'] ?? '');
if ($api === '') {
    $compatAction = (string)($_GET['action'] ?? ($decodedBody['action'] ?? ''));
    if ($compatAction === 'load' || $compatAction === 'save') {
        $api = $compatAction;
    }
}

if ($api === 'load') {
    $meta = get_file_meta($targetFile);
    $activeLocks = read_active_locks($lockFile, $lockTtlSec);
    write_locks($lockFile, $activeLocks);
    $messages = read_chat_messages($chatFile);

    if (!$meta['exists']) {
        $tpl = default_quest_json_template();
        echo json_encode([
            'ok'       => true,
            'exists'   => false,
            'content'  => $tpl,
            'meta'     => ['exists' => false, 'mtime' => 0, 'hash' => sha1($tpl), 'size' => strlen($tpl)],
            'voices'   => get_voice_presets(),
            'commands' => get_dsl_commands(),
            'locks'    => $activeLocks,
            'ttl'      => $lockTtlSec,
            'messages' => $messages,
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $raw = @file_get_contents($targetFile);
    if ($raw === false) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'quest.json の読み込みに失敗しました。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    echo json_encode([
        'ok'       => true,
        'exists'   => true,
        'content'  => $raw,
        'meta'     => get_file_meta($targetFile),
        'voices'   => get_voice_presets(),
        'commands' => get_dsl_commands(),
        'locks'    => $activeLocks,
        'ttl'      => $lockTtlSec,
        'messages' => $messages,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'timeline_list') {
    $events = read_timeline_events($timelineFile);
    echo json_encode([
        'ok'     => true,
        'events' => $events,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'chat_list') {
    $afterSeq = (int)($_GET['after'] ?? 0);
    $all = read_chat_messages($chatFile);
    $filtered = $afterSeq > 0
        ? array_values(array_filter($all, static fn($m) => (int)($m['seq'] ?? 0) > $afterSeq))
        : $all;
    $lastSeq = !empty($all) ? (int)(end($all)['seq'] ?? 0) : $afterSeq;

    echo json_encode([
        'ok'       => true,
        'last_seq' => $lastSeq,
        'messages' => $filtered,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'chat_send' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = $decodedBody;
    $clientId = sanitize_client_id((string)($body['client_id'] ?? ($_COOKIE['quest_editor_client_id'] ?? '')));
    $userName = sanitize_user_name((string)($body['user_name'] ?? ($_COOKIE['quest_editor_user_name'] ?? 'ゲスト')));
    $text     = (string)($body['text'] ?? '');
    $questId  = isset($body['quest_id']) && $body['quest_id'] !== null && $body['quest_id'] !== ''
        ? (int)$body['quest_id']
        : null;

    if ($clientId !== '') {
        set_editor_cookies($clientId, $userName);
    }

    $msg = append_chat_message($chatFile, $userName, $clientId, $text, $questId, $maxChatKeep);
    if ($msg === null) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'メッセージが空か書き込みに失敗しました。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    echo json_encode([
        'ok'      => true,
        'message' => $msg,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'chat_edit' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = $decodedBody;
    $msgId    = (string)($body['id'] ?? '');
    $newText  = (string)($body['text'] ?? '');
    $clientId = sanitize_client_id((string)($body['client_id'] ?? ($_COOKIE['quest_editor_client_id'] ?? '')));

    $updated = edit_chat_message($chatFile, $msgId, $newText, $clientId);
    if ($updated === null) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'チャットメッセージの編集に失敗しました。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    echo json_encode([
        'ok'      => true,
        'message' => $updated,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'chat_delete' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = $decodedBody;
    $msgId = (string)($body['id'] ?? '');
    $deleted = delete_chat_message($chatFile, $msgId);
    if ($deleted === null) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'チャットメッセージの削除に失敗しました。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    echo json_encode([
        'ok'      => true,
        'message' => $deleted,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'backups') {
    $records = read_backup_records($backupFile, $legacyBakDir);
    $currentContent = file_exists($targetFile) ? (string)(@file_get_contents($targetFile) ?: '') : '';
    $users = [];

    foreach ($records as &$r) {
        $u = (string)($r['user_name'] ?? 'ゲスト');
        $users[$u] = ($users[$u] ?? 0) + 1;
        $content = (string)($r['content'] ?? '');
        if (empty($r['hash']) && $content !== '') {
            $r['hash'] = sha1($content);
        }
        $r['diff_vs_current'] = compute_diff_stats($content, $currentContent);
    }
    unset($r);

    echo json_encode([
        'ok'           => true,
        'total'        => count($records),
        'users'        => $users,
        'current_hash' => sha1($currentContent),
        'backups'      => $records,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'restore' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = $decodedBody;
    $backupId  = (string)($body['backup_id'] ?? '');
    $mode      = (string)($body['mode'] ?? 'full');
    $questIds  = isset($body['quest_ids']) && is_array($body['quest_ids'])
        ? array_map('intval', $body['quest_ids'])
        : [];
    $clientId  = sanitize_client_id((string)($body['client_id'] ?? ($_COOKIE['quest_editor_client_id'] ?? '')));
    $userName  = sanitize_user_name((string)($body['user_name'] ?? ($_COOKIE['quest_editor_user_name'] ?? 'ゲスト')));

    if ($clientId !== '') {
        set_editor_cookies($clientId, $userName);
    }

    $records = read_backup_records($backupFile, $legacyBakDir);
    $targetRecord = null;
    foreach ($records as $rec) {
        if ((string)($rec['id'] ?? '') === $backupId) {
            $targetRecord = $rec;
            break;
        }
    }

    if ($targetRecord === null) {
        http_response_code(404);
        echo json_encode(['ok' => false, 'error' => '指定されたバックアップが見つかりません。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $bakJson = json_decode((string)($targetRecord['content'] ?? ''), true);
    if (!is_array($bakJson) || !isset($bakJson['quests']) || !is_array($bakJson['quests'])) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'バックアップデータのJSON構造が不正です。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if (file_exists($targetFile)) {
        append_backup_record($backupFile, $legacyBakDir, $targetFile, $userName, $clientId, $maxBackupKeep, 'pre_restore');
    }

    if ($mode === 'partial') {
        if (empty($questIds)) {
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => '一部復元するクエストを選択してください。'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $currentData = ['quests' => []];
        if (file_exists($targetFile)) {
            $curRaw = @file_get_contents($targetFile);
            $decodedCur = json_decode($curRaw ?: '{}', true);
            if (is_array($decodedCur) && isset($decodedCur['quests']) && is_array($decodedCur['quests'])) {
                $currentData['quests'] = $decodedCur['quests'];
            }
        }

        $selectedMap = [];
        foreach ($bakJson['quests'] as $bq) {
            if (!is_array($bq)) continue;
            $qid = (int)($bq['id'] ?? 0);
            if (in_array($qid, $questIds, true)) {
                $selectedMap[$qid] = $bq;
            }
        }

        $merged = [];
        $appliedIds = [];
        foreach ($currentData['quests'] as $cq) {
            if (!is_array($cq)) continue;
            $qid = (int)($cq['id'] ?? 0);
            if (isset($selectedMap[$qid])) {
                $merged[] = $selectedMap[$qid];
                $appliedIds[] = $qid;
                unset($selectedMap[$qid]);
            } else {
                $merged[] = $cq;
            }
        }
        foreach ($selectedMap as $qid => $newQuest) {
            $merged[] = $newQuest;
            $appliedIds[] = $qid;
        }

        $finalContent = json_encode(['quests' => $merged], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n";
        $logText = "{$userName} さんがバックアップ ({$targetRecord['saved_at']}) からクエストID [" . implode(', ', $appliedIds) . "] を一部復元しました。";
    } else {
        $finalContent = json_encode($bakJson, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n";
        $logText = "{$userName} さんがバックアップ ({$targetRecord['saved_at']}) からフル復元を実行しました。";
    }

    $written = @file_put_contents($targetFile, $finalContent, LOCK_EX);
    if ($written === false) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'quest.json への復元書き込みに失敗しました。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    append_timeline_event(
        $timelineFile,
        'restore',
        $userName,
        $clientId,
        $logText,
        ['mode' => $mode, 'backup_id' => $backupId, 'quest_ids' => $questIds],
        $maxTlKeep
    );

    echo json_encode([
        'ok'       => true,
        'content'  => $finalContent,
        'meta'     => get_file_meta($targetFile),
        'saved_at' => date('Y-m-d H:i:s'),
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'presence' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = $decodedBody;
    $clientId = sanitize_client_id((string)($body['client_id'] ?? ($_COOKIE['quest_editor_client_id'] ?? '')));
    $rawName  = (string)($body['user_name'] ?? ($_COOKIE['quest_editor_user_name'] ?? 'ゲスト'));
    $userName = sanitize_user_name($rawName);
    $afterSeq = (int)($body['after_seq'] ?? 0);

    if ($clientId !== '') {
        set_editor_cookies($clientId, $userName);
    }

    $locks = read_active_locks($lockFile, $lockTtlSec);
    $now = time();
    $updated = [];
    $found = false;

    foreach ($locks as $entry) {
        if ($clientId !== '' && ($entry['client_id'] ?? '') === $clientId) {
            $entry['user_name'] = $userName;
            $entry['last_seen'] = $now;
            $found = true;
        }
        $updated[] = $entry;
    }
    if (!$found && $clientId !== '') {
        $updated[] = [
            'client_id' => $clientId,
            'user_name' => $userName,
            'last_seen' => $now
        ];
    }
    write_locks($lockFile, $updated);

    $allChat = read_chat_messages($chatFile);
    $newChat = $afterSeq > 0
        ? array_values(array_filter($allChat, static fn($m) => (int)($m['seq'] ?? 0) > $afterSeq))
        : $allChat;

    echo json_encode([
        'ok'       => true,
        'meta'     => get_file_meta($targetFile),
        'locks'    => $updated,
        'ttl'      => $lockTtlSec,
        'messages' => $newChat,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'leave' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = $decodedBody;
    $clientId = sanitize_client_id((string)($body['client_id'] ?? ($_COOKIE['quest_editor_client_id'] ?? '')));

    $locks = read_active_locks($lockFile, $lockTtlSec);
    if ($clientId !== '') {
        $locks = array_values(array_filter($locks, fn($e) => ($e['client_id'] ?? '') !== $clientId));
        write_locks($lockFile, $locks);
    }
    echo json_encode(['ok' => true, 'locks' => $locks], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($api === 'save' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $body = $decodedBody;
    if (empty($body)) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => '送信データが不正です。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $createBackup = (bool)($body['backup'] ?? true);
    $force        = (bool)($body['force'] ?? false);
    $isAuto       = (bool)($body['is_auto'] ?? false);
    $baseHash     = (string)($body['base_hash'] ?? '');
    $clientId     = sanitize_client_id((string)($body['client_id'] ?? ($_COOKIE['quest_editor_client_id'] ?? '')));
    $userName     = sanitize_user_name((string)($body['user_name'] ?? ($_COOKIE['quest_editor_user_name'] ?? 'ゲスト')));

    $content = '';
    if (isset($body['content'])) {
        $content = (string)$body['content'];
        $parsed = json_decode($content, true);
        if (json_last_error() !== JSON_ERROR_NONE || !is_array($parsed) || !isset($parsed['quests']) || !is_array($parsed['quests'])) {
            http_response_code(400);
            echo json_encode([
                'ok' => false,
                'error' => 'JSON構文エラーまたは quests 配列の形式不正のため保存できません: ' . json_last_error_msg()
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
        $validation = normalize_and_validate_quests($parsed['quests']);
        if (!$validation['ok']) {
            http_response_code(422);
            echo json_encode($validation, JSON_UNESCAPED_UNICODE);
            exit;
        }
    } elseif (isset($body['quests']) && is_array($body['quests'])) {
        $validation = normalize_and_validate_quests($body['quests']);
        if (!$validation['ok']) {
            http_response_code(422);
            echo json_encode($validation, JSON_UNESCAPED_UNICODE);
            exit;
        }
        $content = json_encode(['quests' => $validation['quests']], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . "\n";
    } else {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => '保存する content または quests 配列が必要です。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $currentMeta = get_file_meta($targetFile);
    if (!$force && $currentMeta['exists'] && $baseHash !== '' && $currentMeta['hash'] !== $baseHash) {
        http_response_code(409);
        echo json_encode([
            'ok'       => false,
            'conflict' => true,
            'error'    => '他の編集者または別ウィンドウで quest.json が更新されています。競合を解決してください。',
            'meta'     => $currentMeta
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ($createBackup && file_exists($targetFile)) {
        append_backup_record($backupFile, $legacyBakDir, $targetFile, $userName, $clientId, $maxBackupKeep, $isAuto ? 'auto_save' : 'manual_save');
    }

    $written = @file_put_contents($targetFile, $content, LOCK_EX);
    if ($written === false) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'quest.json への書き込みに失敗しました（権限を確認してください）。'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    append_timeline_event(
        $timelineFile,
        'save',
        $userName,
        $clientId,
        $isAuto
            ? "{$userName} さんが quest.json を自動保存しました。"
            : "{$userName} さんが quest.json を保存しました。",
        ['bytes' => $written, 'is_auto' => $isAuto, 'backup' => $createBackup],
        $maxTlKeep
    );

    echo json_encode([
        'ok'       => true,
        'bytes'    => $written,
        'saved_at' => date('Y-m-d H:i:s'),
        'meta'     => get_file_meta($targetFile)
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

http_response_code(400);
echo json_encode(['ok' => false, 'error' => '不正なリクエストです。'], JSON_UNESCAPED_UNICODE);