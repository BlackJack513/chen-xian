const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, '正文');
const OUT = path.join(ROOT, 'manifest.json');

const CN_NUM = { '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };

function cnToNum(s) {
  if (!/^[零一二两三四五六七八九十]+$/.test(s)) return null;
  if (s === '十') return 10;
  const parts = s.split('十');
  const head = parts[0] ? CN_NUM[parts[0]] : 1;
  const tail = parts[1] ? CN_NUM[parts[1]] : 0;
  if (parts.length === 1) return CN_NUM[s];
  return head * 10 + tail;
}

function volKey(name) {
  const m = name.match(/卷([零一二两三四五六七八九十]+)/);
  const n = m ? cnToNum(m[1]) : null;
  return n === null ? [1, name] : [0, String(n).padStart(4, '0')];
}

function chapterKey(fileName) {
  const m = fileName.match(/(\d+)/);
  return m ? [0, m[1].padStart(8, '0'), fileName] : [1, '', fileName];
}

function chapterTitle(filePath, fallback) {
  const text = fs.readFileSync(filePath, 'utf8');
  const m = text.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : fallback;
}

const volumes = fs.readdirSync(SRC, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => d.name)
  .sort((a, b) => {
    const [ax, ay] = volKey(a);
    const [bx, by] = volKey(b);
    return ax !== bx ? ax - bx : ay.localeCompare(by);
  })
  .map(name => {
    const dir = path.join(SRC, name);
    const chapters = fs.readdirSync(dir)
      .filter(f => f.toLowerCase().endsWith('.md'))
      .sort((a, b) => {
        const [ax, ay, az] = chapterKey(a);
        const [bx, by, bz] = chapterKey(b);
        return ax !== bx ? ax - bx : (ay !== by ? ay.localeCompare(by) : az.localeCompare(bz));
      })
      .map(f => ({
        file: `正文/${name}/${f}`,
        title: chapterTitle(path.join(dir, f), f.replace(/\.md$/i, ''))
      }));
    return { name, chapters };
  })
  .filter(v => v.chapters.length > 0);

const total = volumes.reduce((n, v) => n + v.chapters.length, 0);
fs.writeFileSync(OUT, JSON.stringify({ book: '沉仙', volumes }, null, 2), 'utf8');
console.log(`manifest.json: ${volumes.length} volume(s), ${total} chapter(s)`);
