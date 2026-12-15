// 拡張機能のアイコン（resources/icon.png）を生成する。
// 使い方: npm run icon
//
// Marketplace のアイコンは 128px 以上の PNG でなければならない（SVG は受け付けられない）。
// 画像ライブラリに依存せず、Node 標準の zlib だけで PNG を書き出す。
//
// 図案: 濃紺の角丸の背景に、ブランチ（縦の線と両端の丸）と、チェックの入った緑の虫眼鏡。
// 「ブランチや PR の状態をひと目で確かめる」という拡張機能の役割を表す。
// アクティビティバーのアイコン（resources/activitybar.svg）と同じ図案にしている。
// VS Code と GitHub のロゴはブランドガイドラインで拡張機能のアイコンへの使用が禁じられているので使わない。
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 256;
/** 縁をなめらかにするため、1 画素を SS x SS に分けて塗り、平均を取る */
const SS = 4;
/** 図形の座標は 1024 x 1024 の下書きの値で書き、SIZE に縮める */
const UNIT = SIZE / 1024;

const BACKGROUND_TOP = [45, 58, 78];
const BACKGROUND_BOTTOM = [22, 30, 42];
const BRANCH = [235, 240, 246];
const LENS = [63, 185, 80];
const CHECK = [235, 240, 246];

/** 角丸の四角までの符号付き距離（内側が負）。座標は下書きの単位 */
function roundedRectDistance(x, y, [left, top, right, bottom], radius) {
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const qx = Math.abs(x - cx) - ((right - left) / 2 - radius);
  const qy = Math.abs(y - cy) - ((bottom - top) / 2 - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return outside + Math.min(Math.max(qx, qy), 0) - radius;
}

function circleDistance(x, y, cx, cy, radius) {
  return Math.hypot(x - cx, y - cy) - radius;
}

/** 両端が丸い太線（線分 a-b から halfWidth まで）の符号付き距離 */
function segmentDistance(x, y, [ax, ay], [bx, by], halfWidth) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0), 1);
  return Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) - halfWidth;
}

function mix(from, to, t) {
  return from.map((value, i) => value + (to[i] - value) * t);
}

/**
 * 下書きの座標 (x, y) の色を、奥の層から順に重ねて求める。
 * 戻り値は [r, g, b, a]（a は 0〜1）。
 */
function colorAt(x, y) {
  let color = [0, 0, 0];
  let alpha = 0;
  const paint = (rgb, a = 1) => {
    const outAlpha = a + alpha * (1 - a);
    if (outAlpha > 0) {
      color = color.map((value, i) => (rgb[i] * a + value * alpha * (1 - a)) / outAlpha);
    }
    alpha = outAlpha;
  };

  // 背景（縦のグラデーション）
  if (roundedRectDistance(x, y, [0, 0, 1024, 1024], 190) > 0) {
    return [0, 0, 0, 0];
  }
  const background = mix(BACKGROUND_TOP, BACKGROUND_BOTTOM, y / 1024);
  paint(background);

  // ブランチ: 縦の線と、両端の輪（輪の内側は背景の色で抜く）
  if (segmentDistance(x, y, [300, 260], [300, 760], 35) <= 0) {
    paint(BRANCH);
  }
  for (const cy of [250, 770]) {
    if (circleDistance(x, y, 300, cy, 95) <= 0) {
      paint(circleDistance(x, y, 300, cy, 45) <= 0 ? background : BRANCH);
    }
  }

  // 虫眼鏡: 輪と柄
  if (circleDistance(x, y, 640, 600, 200) <= 0) {
    paint(circleDistance(x, y, 640, 600, 140) <= 0 ? background : LENS);
  }
  if (segmentDistance(x, y, [780, 740], [890, 850], 45) <= 0) {
    paint(LENS);
  }

  // 虫眼鏡の中のチェック
  if (
    segmentDistance(x, y, [565, 600], [620, 660], 27.5) <= 0 ||
    segmentDistance(x, y, [620, 660], [725, 540], 27.5) <= 0
  ) {
    paint(CHECK);
  }

  return [...color, alpha];
}

function renderPixels() {
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  for (let py = 0; py < SIZE; py++) {
    const row = py * (SIZE * 4 + 1);
    raw[row] = 0; // フィルタなし
    for (let px = 0; px < SIZE; px++) {
      // 透明度を掛けた値で平均し、縁が暗くにじまないようにする
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const [cr, cg, cb, ca] = colorAt(
            (px + (sx + 0.5) / SS) / UNIT,
            (py + (sy + 0.5) / SS) / UNIT
          );
          r += cr * ca;
          g += cg * ca;
          b += cb * ca;
          a += ca;
        }
      }
      const offset = row + 1 + px * 4;
      raw[offset] = a ? Math.round(r / a) : 0;
      raw[offset + 1] = a ? Math.round(g / a) : 0;
      raw[offset + 2] = a ? Math.round(b / a) : 0;
      raw[offset + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return raw;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // ビット深度
header[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header),
  chunk('IDAT', zlib.deflateSync(renderPixels(), { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const out = path.resolve(__dirname, '../resources/icon.png');
fs.writeFileSync(out, png);
console.log('wrote ' + out + ' (' + SIZE + 'x' + SIZE + ', ' + png.length + ' bytes)');
