/**
 * 解析 Kaishi 1.5k zh-CH 导出的 TSV，生成 kaishi_data.js，
 * 并从本机 Anki 媒体库去重复制单词/例句原声与配图。
 *
 * 用法: node build_kaishi.js
 */
const fs = require("fs");
const path = require("path");

const SRC = "c:/Users/Administrator/.cursor/projects/e-beifen-wendangbeifen-chat/attachments/42dde19c-6c65-4108-8c9c-af6b4769e1fd/Kaishi_1.5k__zh-CH.txt";
const MEDIA = "C:/Users/Administrator/AppData/Roaming/Anki2/账户 1/collection.media";
const OUT = __dirname;
const AUDIO_DIR = path.join(OUT, "media", "audio");
const IMG_DIR = path.join(OUT, "media", "img");

const TAG_SPLIT_RE = /(<[^>]+>)/g;
const FURIGANA_RE = /[ \u3000]?([^\s<>\[「『（(、。！？]+)\[([^\[\]]+)\]/g;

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

function unescapeHtml(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function soundName(field) {
  const m = String(field || "").match(/\[sound:([^\]]+)\]/);
  return m ? m[1].trim() : "";
}

function imageName(field) {
  const m = String(field || "").match(/src="([^"]+)"/);
  return m ? unescapeHtml(m[1]).trim() : "";
}

function mainPos(pos) {
  const head = String(pos || "").split(/[，,、]/)[0].trim();
  if (!head) return "其他";
  const keys = ["形容动词", "形容词", "动词", "名词", "副词", "连体词", "感叹词", "接续词", "助动词", "助词"];
  for (const key of keys) if (head.startsWith(key)) return key;
  return head;
}

function parseFreq(value) {
  const n = parseInt(String(value || "").trim(), 10);
  return Number.isFinite(n) ? n : null;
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

function lookup(index, name) {
  if (!name) return null;
  return index.get(name) || index.get(name.normalize("NFC")) || index.get(name.normalize("NFD")) || null;
}

function main() {
  if (!fs.existsSync(SRC)) {
    console.error("找不到词库文件:", SRC);
    process.exit(1);
  }
  if (!fs.existsSync(MEDIA)) {
    console.error("找不到 Anki 媒体库:", MEDIA);
    process.exit(1);
  }

  const rows = parseTsv(fs.readFileSync(SRC, "utf8"));
  const items = [];
  for (const row of rows) {
    const word = String(row[0] || "").trim();
    if (!word || word.startsWith("#") || word.includes("欢迎来到")) continue;
    if (row.length < 8) continue;
    const sentenceRuby = ankiFuriganaToRuby(row[7] || "");
    const wordRuby = ankiFuriganaToRuby(row[3] || word);
    const id = items.length + 1;
    items.push({
      id,
      group: Math.floor((id - 1) / 50) + 1,
      word,
      reading: String(row[1] || "").trim(),
      meaning: String(row[2] || "").trim(),
      wordRuby,
      sentence: stripTags(row[5] || ""),
      sentenceRuby,
      sentenceKana: rubyToKana(sentenceRuby),
      sentenceMeaning: String(row[6] || "").trim(),
      wordSound: soundName(row[4]),
      sentenceSound: soundName(row[8]),
      note: String(row[9] || "").trim(),
      pitch: String(row[10] || "").trim(),
      pitchNote: String(row[11] || "").trim(),
      freq: parseFreq(row[12]),
      imageName: imageName(row[13]),
      pos: String(row[14] || "").trim(),
      posMain: mainPos(row[14]),
      grammar: String(row[15] || "").trim(),
    });
  }

  if (items.length !== 1500) {
    console.error("词条数量不是 1500，实际为", items.length);
    console.error("首条:", items[0] && items[0].word, "末条:", items.at(-1) && items.at(-1).word);
    process.exit(1);
  }

  const leftovers = [];
  for (const item of items) {
    for (const key of ["wordRuby", "sentenceRuby"]) {
      const visible = item[key].replace(/<[^>]+>/g, "");
      if (visible.includes("[") || visible.includes("]")) {
        leftovers.push({ id: item.id, key, sample: item[key].slice(0, 220) });
      }
    }
  }
  if (leftovers.length) {
    console.error("振假名转换后仍有未处理的方括号", leftovers.length);
    leftovers.slice(0, 12).forEach((row) => console.error(row));
    process.exit(1);
  }

  const nihongo = items.find((item) => item.word === "日本語");
  const first = items[0];
  if (!first || first.word !== "私" || !first.wordRuby.includes("<ruby>私<rt>わたし</rt></ruby>")) {
    console.error("首条振假名与预期不符", first && first.wordRuby);
    process.exit(1);
  }
  if (!first.sentenceRuby.includes("<b><ruby>私<rt>わたし</rt></ruby></b>はアンです。")) {
    console.error("首条例句振假名与预期不符", first.sentenceRuby);
    process.exit(1);
  }
  if (!nihongo || !nihongo.sentenceRuby.includes("<ruby>日本<rt>にほん</rt></ruby><ruby>語<rt>ご</rt></ruby>")) {
    console.error("「日本語」振假名与预期不符", nihongo && nihongo.sentenceRuby);
    process.exit(1);
  }

  console.log("解析通过：1500 条。开始索引并复制媒体…");
  const mediaIndex = indexMedia(MEDIA);
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.mkdirSync(IMG_DIR, { recursive: true });

  const audioMap = new Map();
  const imgMap = new Map();
  let audioN = 0;
  let imgN = 0;
  const missingAudio = [];
  const missingImg = [];
  let copied = 0;

  function intern(name, kind) {
    const map = kind === "audio" ? audioMap : imgMap;
    if (map.has(name)) return map.get(name);
    const actual = lookup(mediaIndex, name);
    if (!actual) {
      map.set(name, "");
      (kind === "audio" ? missingAudio : missingImg).push(name);
      return "";
    }
    const ext = path.extname(actual).toLowerCase() || (kind === "audio" ? ".mp3" : ".webp");
    const short = kind === "audio"
      ? `a${String(++audioN).padStart(4, "0")}${ext}`
      : `i${String(++imgN).padStart(4, "0")}${ext}`;
    const dest = path.join(kind === "audio" ? AUDIO_DIR : IMG_DIR, short);
    const src = path.join(MEDIA, actual);
    if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(src).size) {
      fs.copyFileSync(src, dest);
      copied++;
      if (copied % 400 === 0) console.log("已复制", copied, "个新媒体文件…");
    }
    map.set(name, short);
    return short;
  }

  for (const item of items) {
    item.wordAudio = item.wordSound ? intern(item.wordSound, "audio") : "";
    item.sentenceAudio = item.sentenceSound ? intern(item.sentenceSound, "audio") : "";
    item.image = item.imageName ? intern(item.imageName, "img") : "";
    delete item.wordSound;
    delete item.sentenceSound;
    delete item.imageName;
  }

  const payload = {
    source: "Kaishi 1.5k zh-CH 1.3.0",
    count: items.length,
    items,
  };
  let js = "window.KAISHI_DATA=" + JSON.stringify(payload) + ";\n";
  js = js.replace(/</g, "\\u003c");
  fs.writeFileSync(path.join(OUT, "kaishi_data.js"), js, "utf8");

  const withWordAudio = items.filter((item) => item.wordAudio).length;
  const withSentenceAudio = items.filter((item) => item.sentenceAudio).length;
  const withImage = items.filter((item) => item.image).length;
  const posCount = {};
  for (const item of items) posCount[item.posMain] = (posCount[item.posMain] || 0) + 1;

  console.log("--- 构建报告 ---");
  console.log("词条", items.length);
  console.log("单词原声", withWordAudio, "/", items.length, "唯一文件", audioMap.size - missingAudio.length, "缺失", missingAudio.length);
  console.log("例句原声", withSentenceAudio, "/", items.length, "缺失", missingAudio.length ? "(见上，按文件计)" : 0);
  console.log("配图", withImage, "/", items.length, "唯一文件", imgMap.size - missingImg.length, "缺失", missingImg.length);
  console.log("本次新复制文件", copied);
  console.log("词性", JSON.stringify(posCount, null, 0));
  if (missingAudio.length) console.log("缺失音频示例:", missingAudio.slice(0, 15).join(" | "));
  if (missingImg.length) console.log("缺失配图示例:", missingImg.slice(0, 15).join(" | "));
  console.log("样例1", first.word, first.wordAudio, first.sentenceAudio, first.image);
  console.log("样例日本語", nihongo.wordAudio, nihongo.sentenceRuby.slice(0, 160));
}

main();
