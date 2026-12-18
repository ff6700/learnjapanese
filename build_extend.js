/**
 * 把 eggrolls JLPT 10k 中还没有的词按 JPDB v2.2 词频接到 Kaishi 前 1500 条之后。
 * 写法加读音已经在前 1500 里的，只附加例句、关联词和反义词。
 *
 * 用法: node build_extend.js
 */
const fs = require("fs");
const path = require("path");

const OUT = __dirname;
const DATA_PATH = path.join(OUT, "kaishi_data.js");
const EGG = "E:/download/eggrolls-JLPT10k-v3.5.txt";
const MEDIA = "C:/Users/Administrator/AppData/Roaming/Anki2/账户 1/collection.media";
const AUDIO_DIR = path.join(OUT, "media", "audio");
const AUDIO_MAP = path.join(OUT, "media", "audio-map.json");
const FREQ_JSON = path.join(OUT, ".cache", "term_meta_bank_1.json");
const CORE_COUNT = 1500;

const TAG_SPLIT_RE = /(<[^>]+>)/g;
const FURIGANA_RE = /[ \u3000]?([^\s<>\[「『（(、。！？]+)\[([^\[\]]+)\]/g;
const FIELD_NAMES = [
  "Notetype", "Deck", "NoteID", "VocabKanji", "VocabPitch", "VocabPoS", "VocabFurigana",
  "VocabDefSC", "VocabDefTC", "VocabPlus", "VocabAudio",
  "SentType1", "SentKanji1", "SentFurigana1", "SentDefSC1", "SentDefTC1", "SentAudio1",
  "SentType2", "SentKanji2", "SentFurigana2", "SentDefSC2", "SentDefTC2", "SentAudio2",
  "SentType3", "SentKanji3", "SentFurigana3", "SentDefSC3", "SentDefTC3", "SentAudio3",
  "SentType4", "SentKanji4", "SentFurigana4", "SentDefSC4", "SentDefTC4", "SentAudio4",
  "Sort", "Alt1", "Alt2", "Tags"
];
const POS_TOKENS = [
  ["自他動3", "自他动词"], ["自他動2", "自他动词"], ["自他動1", "自他动词"],
  ["自動3", "自动词"], ["自動2", "自动词"], ["自動1", "自动词"],
  ["他動3", "他动词"], ["他動2", "他动词"], ["他動1", "他动词"],
  ["補動", "补助动词"], ["補形", "补助形容词"],
  ["イ形", "形容词"], ["ナ形", "形容动词"], ["形動トタル", "タルト形容动词"],
  ["副助", "副助词"], ["格助", "格助词"], ["接助", "接续助词"], ["終助", "终助词"],
  ["助動", "助动词"], ["連体", "连体词"], ["連語", "连语"],
  ["接頭", "前缀"], ["接尾", "接尾词"], ["成句", "惯用句"],
  ["自動", "自动词"], ["他動", "他动词"], ["感", "感叹词"], ["副", "副词"],
  ["代", "代词"], ["名", "名词"], ["造", "造语"], ["動", "动词"], ["接", "接续词"]
].sort((a, b) => b[0].length - a[0].length);

function parseTsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\r") continue;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') inQuotes = true;
    else if (c === "\t") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function ankiFuriganaToRuby(text) {
  const parts = String(text || "").split(TAG_SPLIT_RE);
  return parts
    .map((part) => {
      if (part.startsWith("<") && part.endsWith(">")) return part;
      return part.replace(FURIGANA_RE, "<ruby>$1<rt>$2</rt></ruby>");
    })
    .join("");
}

function stripTags(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function rubyToKana(html) {
  const text = String(html || "").replace(
    /<ruby>(?:(?!<\/ruby>).)*?<rt>(.*?)<\/rt><\/ruby>/g,
    "$1"
  );
  return stripTags(text);
}

function soundName(field) {
  const m = String(field || "").match(/\[sound:([^\]]+)\]/);
  return m ? m[1].trim() : "";
}

function kataToHira(value) {
  return String(value || "").replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function displayWord(value) {
  return String(value || "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, "").trim();
}

function normKana(value) {
  return kataToHira(String(value || "").replace(/[〜~～]/g, "").replace(/\s+/g, "").trim());
}

function matchKey(word, reading) {
  return displayWord(word).replace(/[〜~～]/g, "") + "\0" + normKana(reading);
}

function normText(value) {
  return stripTags(value).replace(/\s+/g, "").replace(/[。．.、，,！!？?「」『』（）()]/g, "");
}

function noteHtml(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const escaped = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return ankiFuriganaToRuby(escaped);
}

function posMain(raw) {
  const head = String(raw || "").split("・")[0].replace(/[⓪①②③④⑤⑥⑦⑧⑨\d]/g, "");
  if (head.startsWith("イ形")) return "形容词";
  if (head.startsWith("ナ形") || head.startsWith("形動")) return "形容动词";
  if (head.includes("動")) return "动词";
  if (head.startsWith("名")) return "名词";
  if (head.startsWith("助動")) return "助动词";
  if (head.includes("助")) return "助词";
  if (head.startsWith("副")) return "副词";
  if (head.startsWith("連体")) return "连体词";
  if (head.startsWith("感")) return "感叹词";
  if (head.startsWith("接頭")) return "前缀";
  if (head.startsWith("接尾")) return "接尾词";
  if (head.startsWith("代")) return "代词";
  if (head.startsWith("接")) return "接续词";
  return "其他";
}

function translatePos(raw) {
  const map = Object.fromEntries(POS_TOKENS);
  const re = new RegExp(POS_TOKENS.map((token) => token[0]).join("|"), "g");
  return String(raw || "").replace(re, (hit) => map[hit]).replace(/・/g, "·").trim();
}

function levelOf(note) {
  const m = String(note.Deck || "").match(/N([1-5])/);
  return m ? "N" + m[1] : "";
}

function cleanPitch(value) {
  const text = String(value || "").trim();
  if (!text || /[<>]/.test(text)) return "";
  return text;
}

function loadKaishi() {
  const raw = fs.readFileSync(DATA_PATH, "utf8");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  const data = JSON.parse(raw.slice(start, end + 1));
  const core = data.items.filter((item) => item.id <= CORE_COUNT);
  if (core.length !== CORE_COUNT) {
    console.error("前 1500 条数量不对", core.length);
    process.exit(1);
  }
  core.sort((a, b) => a.id - b.id);
  if (core[0].word !== "私" || core[0].id !== 1 || core[CORE_COUNT - 1].id !== CORE_COUNT) {
    console.error("核心词顺序异常", core[0].word, core[CORE_COUNT - 1].id);
    process.exit(1);
  }
  for (const item of core) {
    delete item.extra;
    delete item.sentenceKind;
    delete item.level;
  }
  return core;
}

function loadNotes() {
  const rows = parseTsv(fs.readFileSync(EGG, "utf8"));
  const notes = [];
  for (const row of rows) {
    if (!row[0] || String(row[0]).startsWith("#")) continue;
    const body = row.length === FIELD_NAMES.length + 1 ? row.slice(1) : row;
    if (body.length < FIELD_NAMES.length) continue;
    const note = {};
    FIELD_NAMES.forEach((name, index) => {
      note[name] = body[index] || "";
    });
    if (!displayWord(note.VocabKanji)) continue;
    notes.push(note);
  }
  return notes;
}

function readFreqEntry(data) {
  if (typeof data === "number") return { reading: "", freq: data };
  if (!data || typeof data !== "object") return null;
  if (data.frequency && typeof data.frequency === "object" && Number.isFinite(data.frequency.value)) {
    return { reading: data.reading || "", freq: data.frequency.value };
  }
  if (Number.isFinite(data.value)) return { reading: data.reading || "", freq: data.value };
  if (Number.isFinite(data.frequency)) return { reading: data.reading || "", freq: data.frequency };
  return null;
}

function loadFreq() {
  if (!fs.existsSync(FREQ_JSON)) {
    console.error("找不到词频表", FREQ_JSON);
    process.exit(1);
  }
  console.log("读取 JPDB v2.2 词频…");
  const rows = JSON.parse(fs.readFileSync(FREQ_JSON, "utf8"));
  const map = new Map();
  let stored = 0;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const parsed = readFreqEntry(row[2]);
    if (!parsed || !Number.isFinite(parsed.freq) || parsed.freq <= 0) continue;
    const term = String(row[0] || "");
    const keys = new Set([term, normKana(term)].filter(Boolean));
    const entry = { reading: normKana(parsed.reading), freq: parsed.freq };
    for (const key of keys) {
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
      }
      list.push(entry);
    }
    stored++;
  }
  console.log("词频条目", stored, "索引", map.size);
  return map;
}

function listFor(map, form) {
  if (!form) return null;
  return map.get(form) || map.get(normKana(form)) || null;
}

function minFreq(list) {
  let best = Infinity;
  for (const entry of list) if (entry.freq < best) best = entry.freq;
  return best;
}

function lookupFreq(map, word, reading) {
  const forms = [];
  const shown = displayWord(word);
  const bare = shown.replace(/[〜~～]/g, "");
  if (shown) forms.push(shown);
  if (bare && bare !== shown) forms.push(bare);
  const readingNorm = normKana(reading);
  for (const form of forms) {
    const list = listFor(map, form);
    if (!list) continue;
    if (readingNorm) {
      const exact = list.filter((entry) => entry.reading && entry.reading === readingNorm);
      if (exact.length) return { freq: minFreq(exact), how: "reading" };
    }
  }
  for (const form of forms) {
    const list = listFor(map, form);
    if (list && list.length) return { freq: minFreq(list), how: "word" };
  }
  const kanaList = listFor(map, readingNorm);
  if (kanaList && kanaList.length) return { freq: minFreq(kanaList), how: "kana" };
  return null;
}

function slotsOf(note) {
  const slots = [];
  for (let i = 1; i <= 4; i++) {
    const type = String(note["SentType" + i] || "").trim();
    const kanji = String(note["SentKanji" + i] || "").trim();
    const furi = String(note["SentFurigana" + i] || "").trim();
    const meaning = stripTags(note["SentDefSC" + i] || "");
    const audioName = soundName(note["SentAudio" + i]);
    if (!kanji && !furi && !meaning) continue;
    let kind = "example";
    if (type === "関") kind = "related";
    else if (type === "対") kind = "antonym";
    const ruby = ankiFuriganaToRuby(furi || kanji);
    const text = stripTags(kanji || furi);
    if (!text && !meaning) continue;
    slots.push({ kind, text, ruby, meaning, audioName });
  }
  return slots;
}

function slotKey(slot) {
  return slot.kind + "\0" + normText(slot.text);
}

function pushExtra(item, slot, primaryNorm) {
  if (!slot.text && !slot.meaning) return;
  if (primaryNorm && slot.text && normText(slot.text) === primaryNorm) return;
  if (!item.extra) item.extra = [];
  const key = slotKey(slot);
  if (item.extra.some((extra) => slotKey(extra) === key)) return;
  const extra = { kind: slot.kind, text: slot.text, ruby: slot.ruby };
  if (slot.meaning) extra.meaning = slot.meaning;
  if (slot.audioName) extra.audioName = slot.audioName;
  item.extra.push(extra);
}

function indexMedia(dir) {
  const index = new Map();
  for (const name of fs.readdirSync(dir)) {
    index.set(name, name);
    index.set(name.normalize("NFC"), name);
    index.set(name.normalize("NFD"), name);
  }
  return index;
}

function lookupMedia(index, name) {
  if (!name) return null;
  return index.get(name) || index.get(name.normalize("NFC")) || index.get(name.normalize("NFD")) || null;
}

function main() {
  if (!fs.existsSync(EGG)) {
    console.error("找不到牌组", EGG);
    process.exit(1);
  }
  if (!fs.existsSync(MEDIA)) {
    console.error("找不到 Anki 媒体库", MEDIA);
    process.exit(1);
  }

  const core = loadKaishi();
  const notes = loadNotes();
  const freqMap = loadFreq();
  console.log("eggrolls", notes.length, "核心", core.length);

  const coreByKey = new Map();
  for (const item of core) {
    const key = matchKey(item.word, item.reading);
    if (!coreByKey.has(key)) coreByKey.set(key, item);
  }

  const fresh = new Map();
  let matchedNotes = 0;
  for (const note of notes) {
    const word = displayWord(note.VocabKanji);
    const reading = String(note.VocabFurigana || "").trim();
    const key = matchKey(word, reading);
    const hit = coreByKey.get(key);
    if (hit) {
      matchedNotes++;
      const primaryNorm = normText(hit.sentence);
      for (const slot of slotsOf(note)) pushExtra(hit, slot, primaryNorm);
      continue;
    }
    if (!fresh.has(key)) fresh.set(key, []);
    fresh.get(key).push(note);
  }

  const how = { reading: 0, word: 0, kana: 0, sort: 0, none: 0 };
  const compared = [];
  const added = [];
  for (const [key, group] of fresh) {
    const head = group[0];
    const word = displayWord(head.VocabKanji);
    const reading = String(head.VocabFurigana || "").trim();
    const slots = [];
    const seen = new Set();
    let wordAudioName = "";
    let sortFallback = null;
    for (const note of group) {
      if (!wordAudioName) wordAudioName = soundName(note.VocabAudio);
      const sort = String(note.Sort || "").trim();
      if (/^\d+$/.test(sort) && sort !== "999999") {
        const rank = Number(sort);
        if (sortFallback == null || rank < sortFallback) sortFallback = rank;
      }
      for (const slot of slotsOf(note)) {
        const id = slotKey(slot);
        if (seen.has(id)) continue;
        seen.add(id);
        slots.push(slot);
      }
    }
    let primaryIndex = slots.findIndex((slot) => slot.kind === "example");
    if (primaryIndex < 0) primaryIndex = slots.length ? 0 : -1;
    const primary = primaryIndex >= 0 ? slots[primaryIndex] : null;
    const found = lookupFreq(freqMap, word, reading);
    let freq = null;
    if (found) {
      freq = found.freq;
      how[found.how]++;
    } else if (sortFallback != null) {
      freq = sortFallback;
      how.sort++;
    } else {
      how.none++;
    }
    if (sortFallback != null && found) compared.push(Math.abs(found.freq - sortFallback));
    const item = {
      word,
      reading,
      meaning: stripTags(head.VocabDefSC || ""),
      wordRuby: ankiFuriganaToRuby(String(head.VocabKanji || "").trim()) || word,
      sentence: primary ? primary.text : "",
      sentenceRuby: primary ? primary.ruby : "",
      sentenceKana: primary ? rubyToKana(primary.ruby) : "",
      sentenceMeaning: primary ? primary.meaning : "",
      note: noteHtml(head.VocabPlus),
      pitch: cleanPitch(head.VocabPitch),
      pitchNote: "",
      freq,
      pos: translatePos(head.VocabPoS) || "其他",
      posMain: posMain(head.VocabPoS),
      grammar: "",
      level: levelOf(head),
      wordAudioName,
      _ord: added.length
    };
    if (primary && primary.kind !== "example") item.sentenceKind = primary.kind;
    if (primary && primary.audioName) item.sentenceAudioName = primary.audioName;
    const primaryNorm = primary ? normText(primary.text) : "";
    for (let i = 0; i < slots.length; i++) {
      if (i === primaryIndex) continue;
      pushExtra(item, slots[i], primaryNorm);
    }
    added.push(item);
  }

  added.sort((a, b) => {
    if (a.freq == null && b.freq == null) return a._ord - b._ord;
    if (a.freq == null) return 1;
    if (b.freq == null) return -1;
    if (a.freq !== b.freq) return a.freq - b.freq;
    return a._ord - b._ord;
  });

  compared.sort((a, b) => a - b);
  const close = compared.filter((diff) => diff <= 30).length;
  console.log("匹配到核心", matchedNotes, "新增", added.length);
  console.log("词频来源", how);
  console.log(
    "与牌组整数排名比对", compared.length,
    "相差不超过 30", close,
    "中位差", compared.length ? compared[Math.floor(compared.length / 2)] : "-"
  );
  if (matchedNotes < 1200 || added.length < 8500 || added.length > 9800) {
    console.error("合并数量异常，停止写入");
    process.exit(1);
  }
  if (compared.length > 100 && close / compared.length < 0.3) {
    console.error("JPDB 排名与牌组整数排名差得太多，停止写入");
    process.exit(1);
  }

  const withExtra = core.filter((item) => item.extra && item.extra.length).length;
  console.log("核心词附加内容", withExtra);
  console.log("新增前 5 个", added.slice(0, 5).map((item) => item.word + " " + item.freq + " " + item.level).join(" | "));
  console.log("无词频", how.none, "末尾示例", added.filter((item) => item.freq == null).slice(0, 8).map((item) => item.word).join(" "));

  console.log("索引 Anki 媒体库…");
  const mediaIndex = indexMedia(MEDIA);
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const saved = fs.existsSync(AUDIO_MAP) ? JSON.parse(fs.readFileSync(AUDIO_MAP, "utf8")) : {};
  let audioN = 2972;
  for (const short of Object.values(saved)) {
    const m = String(short).match(/^a(\d+)/);
    if (m) audioN = Math.max(audioN, Number(m[1]));
  }
  let copied = 0;
  let missing = 0;
  const missingSample = [];

  function intern(name) {
    if (!name) return "";
    if (Object.prototype.hasOwnProperty.call(saved, name)) {
      const short = saved[name];
      const dest = path.join(AUDIO_DIR, short);
      if (!fs.existsSync(dest)) {
        const actual = lookupMedia(mediaIndex, name);
        if (!actual) return "";
        fs.copyFileSync(path.join(MEDIA, actual), dest);
        copied++;
      }
      return short;
    }
    const actual = lookupMedia(mediaIndex, name);
    if (!actual) {
      missing++;
      if (missingSample.length < 12) missingSample.push(name);
      saved[name] = "";
      return "";
    }
    const ext = path.extname(actual).toLowerCase() || ".mp3";
    const short = "a" + String(++audioN).padStart(4, "0") + ext;
    const dest = path.join(AUDIO_DIR, short);
    const src = path.join(MEDIA, actual);
    if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(src).size) {
      fs.copyFileSync(src, dest);
      copied++;
      if (copied % 1000 === 0) console.log("已复制", copied);
    }
    saved[name] = short;
    return short;
  }

  function bindAudio(entry) {
    if (!entry || !entry.audioName) return;
    const file = intern(entry.audioName);
    delete entry.audioName;
    if (file) entry.audio = file;
  }

  for (const item of core) {
    if (!item.extra) continue;
    for (const extra of item.extra) bindAudio(extra);
  }
  for (const item of added) {
    item.wordAudio = item.wordAudioName ? intern(item.wordAudioName) : "";
    item.sentenceAudio = item.sentenceAudioName ? intern(item.sentenceAudioName) : "";
    delete item.wordAudioName;
    delete item.sentenceAudioName;
    delete item._ord;
    if (item.extra) {
      for (const extra of item.extra) bindAudio(extra);
      if (!item.extra.length) delete item.extra;
    }
  }
  for (const item of core) {
    if (item.extra && !item.extra.length) delete item.extra;
  }

  added.forEach((item, index) => {
    const id = CORE_COUNT + index + 1;
    item.id = id;
    item.group = Math.floor((id - 1) / 50) + 1;
  });

  const items = core.concat(added);
  if (items.length !== core.length + added.length) {
    console.error("拼接失败");
    process.exit(1);
  }
  if (items[0].word !== "私" || items[0].sentence !== "私はアンです。") {
    console.error("核心首条被改动");
    process.exit(1);
  }

  fs.writeFileSync(AUDIO_MAP, JSON.stringify(saved));
  const payload = {
    source: "Kaishi 1.5k zh-CH 1.3.0 + eggrolls JLPT10k v3.5",
    count: items.length,
    coreCount: CORE_COUNT,
    items
  };
  let js = "window.KAISHI_DATA=" + JSON.stringify(payload) + ";\n";
  js = js.replace(/</g, "\\u003c");
  fs.writeFileSync(DATA_PATH, js);

  const levels = {};
  for (const item of added) levels[item.level || "无"] = (levels[item.level || "无"] || 0) + 1;
  console.log("--- 完成 ---");
  console.log("词条", items.length, "分组", items[items.length - 1].group);
  console.log("等级", JSON.stringify(levels));
  console.log("复制音频", copied, "缺失", missing);
  if (missingSample.length) console.log("缺失示例", missingSample.join(" | "));
  console.log("末条", items[items.length - 1].id, items[items.length - 1].word, items[items.length - 1].freq);
}

main();
