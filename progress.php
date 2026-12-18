<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$dir = __DIR__ . '/data';
$path = $dir . '/progress.json';
$lockPath = $dir . '/progress.lock';
$maxBytes = 1024 * 1024;

function textLength(string $value): int
{
    return function_exists('mb_strlen') ? mb_strlen($value) : strlen($value);
}

function clipText(string $value, int $max): string
{
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $max);
    }
    return substr($value, 0, $max);
}

function maxItemId(): int
{
    static $max = null;
    if ($max !== null) {
        return $max;
    }
    $head = @file_get_contents(__DIR__ . '/kaishi_data.js', false, null, 0, 240);
    if (is_string($head) && preg_match('/"count"\s*:\s*(\d+)/', $head, $match)) {
        $max = (int)$match[1];
    } else {
        $max = 10753;
    }
    if ($max < 1) {
        $max = 10753;
    }
    return $max;
}

function respond(array $data, int $code = 200): void
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function asObject(array $data): array|stdClass
{
    return $data === [] ? new stdClass() : $data;
}

function readProgress(string $path): ?array
{
    if (!is_file($path)) {
        return null;
    }
    $raw = file_get_contents($path);
    if (!is_string($raw) || $raw === '') {
        return null;
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : null;
}

function validId(string $key, int $maxId): ?int
{
    if (!preg_match('/^\d+$/', $key)) {
        return null;
    }
    $id = (int)$key;
    if ($id < 1 || $id > $maxId) {
        return null;
    }
    return $id;
}

function sanitizePrefs(array $prefs): array
{
    $out = [];
    $mode = $prefs['mode'] ?? null;
    if ($mode === 'list' || $mode === 'card') {
        $out['mode'] = $mode;
    }
    if (isset($prefs['query']) && is_string($prefs['query'])) {
        $out['query'] = clipText($prefs['query'], 100);
    }
    if (isset($prefs['group']) && is_numeric($prefs['group'])) {
        $group = (int)$prefs['group'];
        if ($group >= 0 && $group <= 1000) {
            $out['group'] = $group;
        }
    }
    $levels = ['全部', '核心', 'N5', 'N4', 'N3', 'N2', 'N1'];
    if (isset($prefs['level']) && in_array($prefs['level'], $levels, true)) {
        $out['level'] = $prefs['level'];
    }
    if (isset($prefs['pos']) && is_string($prefs['pos']) && textLength($prefs['pos']) <= 20) {
        $out['pos'] = $prefs['pos'];
    }
    $statuses = ['全部', '未标记', '待复习', '已掌握', '收藏'];
    if (isset($prefs['status']) && in_array($prefs['status'], $statuses, true)) {
        $out['status'] = $prefs['status'];
    }
    foreach (['freqFrom', 'freqTo'] as $key) {
        if (isset($prefs[$key]) && is_string($prefs[$key]) && preg_match('/^\d{0,7}$/', $prefs[$key])) {
            $out[$key] = $prefs[$key];
        }
    }
    if (isset($prefs['page']) && is_numeric($prefs['page'])) {
        $page = (int)$prefs['page'];
        if ($page >= 0 && $page < 10000) {
            $out['page'] = $page;
        }
    }
    foreach (['hideFurigana', 'maskMeaning', 'showDetail', 'loopPlaylist', 'autoNextGroup', 'shuffle', 'autoplay', 'showFrontSentence'] as $key) {
        if (array_key_exists($key, $prefs) && is_bool($prefs[$key])) {
            $out[$key] = $prefs[$key];
        }
    }
    if (isset($prefs['rate']) && is_numeric($prefs['rate'])) {
        $rate = (float)$prefs['rate'];
        foreach ([0.75, 1.0, 1.25] as $allowed) {
            if (abs($rate - $allowed) < 0.001) {
                $out['rate'] = $allowed === 1.0 ? 1 : $allowed;
                break;
            }
        }
    }
    $playlistMode = $prefs['playlistMode'] ?? null;
    if ($playlistMode === 'ws' || $playlistMode === 'wws') {
        $out['playlistMode'] = $playlistMode;
    }
    $theme = $prefs['theme'] ?? null;
    if ($theme === 'light' || $theme === 'dark') {
        $out['theme'] = $theme;
    }
    return $out;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $data = readProgress($path);
    if ($data === null) {
        respond([
            'version' => 1,
            'missing' => true,
            'status' => new stdClass(),
            'fav' => new stdClass(),
            'prefs' => new stdClass(),
        ]);
    }
    unset($data['missing']);
    respond($data);
}

if ($method !== 'POST') {
    header('Allow: GET, POST');
    respond(['error' => 'method'], 405);
}

$length = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
if ($length > $maxBytes) {
    respond(['error' => 'too large'], 413);
}
$raw = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
if (!is_string($raw) || strlen($raw) > $maxBytes) {
    respond(['error' => 'too large'], 413);
}
$data = json_decode($raw, true);
if (!is_array($data)) {
    respond(['error' => 'bad json'], 400);
}

$maxId = maxItemId();
$status = [];
if (isset($data['status']) && is_array($data['status'])) {
    foreach ($data['status'] as $key => $value) {
        $id = validId((string)$key, $maxId);
        if ($id === null) {
            continue;
        }
        if ($value !== 'known' && $value !== 'review') {
            continue;
        }
        $status[(string)$id] = $value;
    }
}
$fav = [];
if (isset($data['fav']) && is_array($data['fav'])) {
    foreach ($data['fav'] as $key => $value) {
        if (!$value) {
            continue;
        }
        $id = validId((string)$key, $maxId);
        if ($id === null) {
            continue;
        }
        $fav[(string)$id] = true;
    }
}
$prefs = [];
if (isset($data['prefs']) && is_array($data['prefs'])) {
    $prefs = sanitizePrefs($data['prefs']);
}

$out = [
    'version' => 1,
    'status' => asObject($status),
    'fav' => asObject($fav),
    'prefs' => asObject($prefs),
];
$json = json_encode($out, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
if ($json === false) {
    respond(['error' => 'encode'], 500);
}

if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
    respond(['error' => 'store'], 500);
}

$lock = fopen($lockPath, 'c');
if ($lock === false) {
    respond(['error' => 'store'], 500);
}
if (!flock($lock, LOCK_EX)) {
    fclose($lock);
    respond(['error' => 'store'], 500);
}

$tmp = $path . '.tmp';
$written = file_put_contents($tmp, $json, LOCK_EX);
if ($written === false || !rename($tmp, $path)) {
    @unlink($tmp);
    flock($lock, LOCK_UN);
    fclose($lock);
    respond(['error' => 'store'], 500);
}

flock($lock, LOCK_UN);
fclose($lock);
respond(['ok' => true]);
