import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const outputDirectory = resolve(scriptDirectory, 'generated');

if (!outputDirectory.startsWith(`${scriptDirectory}\\`) && !outputDirectory.startsWith(`${scriptDirectory}/`)) {
  throw new Error(`Refusing to write outside the analytics directory: ${outputDirectory}`);
}

if (existsSync(outputDirectory)) {
  rmSync(outputDirectory, { recursive: true, force: true });
}
mkdirSync(outputDirectory, { recursive: true });

const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 6, 29, 12, 0, 0);
const USER_COUNT = 10_000;
const ORDER_COUNT = 100_000;
const READING_COUNT = 150_000;
const POINTS_LEDGER_COUNT = 50_000;

function csv(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function iso(timestamp) {
  return new Date(timestamp).toISOString().replace('T', ' ').replace('.000Z', '');
}

function deterministic(seed) {
  let value = seed >>> 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  return (value >>> 0) / 0x1_0000_0000;
}

async function writeCsv(name, headers, count, rowForIndex) {
  const path = resolve(outputDirectory, `${name}.csv`);
  const stream = createWriteStream(path, { encoding: 'utf8' });
  stream.write(`${headers.join(',')}\n`);

  let buffer = '';
  for (let index = 1; index <= count; index += 1) {
    buffer += `${rowForIndex(index).map(csv).join(',')}\n`;
    if (index % 2_000 === 0) {
      if (!stream.write(buffer)) await once(stream, 'drain');
      buffer = '';
    }
  }
  if (buffer && !stream.write(buffer)) await once(stream, 'drain');
  stream.end();
  await once(stream, 'finish');
}

const works = [
  ['星轨书店的魔女', 'NOVEL', '奇幻'],
  ['雨港机械少女', 'MANGA', '科幻'],
  ['月面社团观察日志', 'NOVEL', '校园'],
  ['雾都列车终点站', 'NOVEL', '悬疑'],
  ['深海邮局来信', 'MANGA', '治愈'],
  ['零时咖啡馆', 'NOVEL', '都市'],
  ['白塔之外的风', 'MANGA', '冒险'],
  ['银河维修手册', 'NOVEL', '科幻'],
  ['夏日天台电台', 'MANGA', '校园'],
  ['冬眠城市漫游', 'NOVEL', '都市'],
  ['青鸟侦探事务所', 'MANGA', '悬疑'],
  ['旧书页里的海', 'NOVEL', '治愈'],
  ['钟楼魔法实习生', 'MANGA', '奇幻'],
  ['远航者的早餐', 'NOVEL', '冒险'],
  ['雨后第七码头', 'MANGA', '都市'],
  ['北境星图', 'NOVEL', '冒险'],
  ['无人区信号', 'MANGA', '科幻'],
  ['放学后的观测站', 'NOVEL', '校园'],
  ['纸月亮旅馆', 'MANGA', '奇幻'],
  ['夜航灯塔', 'NOVEL', '治愈'],
  ['回声档案馆', 'MANGA', '悬疑'],
  ['慢速宇宙', 'NOVEL', '科幻'],
  ['风铃街十九号', 'MANGA', '都市'],
  ['云端露营指南', 'NOVEL', '冒险']
];

const products = Array.from({ length: 24 }, (_, index) => {
  const source = works[index];
  const productType = index % 3 === 0 ? 'BOOK' : index % 3 === 1 ? 'GOODS' : 'DIGITAL';
  return [`${source[0]} ${productType === 'BOOK' ? '单行本' : productType === 'GOODS' ? '主题周边' : '数字特典'}`, productType];
});

await writeCsv('app_user', ['id', 'status', 'vip_until', 'created_at'], USER_COUNT, (id) => {
  const createdAt = NOW - ((id * 37) % 180) * DAY_MS;
  const vip = id % 7 === 0 ? iso(NOW + ((id % 120) + 1) * DAY_MS) : null;
  return [id, id % 101 === 0 ? 'DISABLED' : 'ACTIVE', vip, iso(createdAt)];
});

await writeCsv('work', ['id', 'title', 'work_type', 'category', 'status'], works.length, (id) => {
  const [title, workType, category] = works[id - 1];
  return [id, title, workType, category, 'PUBLISHED'];
});

await writeCsv('product', ['id', 'title', 'product_type', 'status'], products.length, (id) => {
  const [title, productType] = products[id - 1];
  return [id, title, productType, 'ON_SALE'];
});

await writeCsv('sku', ['id', 'product_id', 'sku_name', 'price_cents', 'status'], products.length, (id) => {
  return [id, id, '标准款', 1_900 + (id % 12) * 500, 'ACTIVE'];
});

await writeCsv(
  'orders',
  ['id', 'order_no', 'user_id', 'order_type', 'total_cents', 'total_points', 'status', 'fulfillment_status',
    'payment_no', 'cancel_reason', 'paid_at', 'cancelled_at', 'created_at', 'updated_at'],
  ORDER_COUNT,
  (id) => {
    const random = deterministic(id * 7919);
    const createdAt = NOW - ((id * 53) % 180) * DAY_MS - (id % 86_400) * 1_000;
    const orderType = id % 20 < 14 ? 'PRODUCT' : id % 20 < 17 ? 'VIP' : 'POINTS';
    const status = random < 0.76 ? 'PAID' : random < 0.88 ? 'CANCELLED' : 'PENDING_PAYMENT';
    const totalCents = orderType === 'POINTS' ? 0 : orderType === 'VIP' ? 2_500 + (id % 3) * 2_500 : 1_900 + (id % 12) * 500;
    const totalPoints = orderType === 'POINTS' ? 10 + (id % 5) * 5 : 0;
    const paymentNo = orderType !== 'POINTS' ? `PAY-DEMO-${String(id).padStart(8, '0')}` : null;
    const paidAt = status === 'PAID' ? iso(createdAt + 60_000 + (id % 600) * 1_000) : null;
    const cancelledAt = status === 'CANCELLED' ? iso(createdAt + 120_000) : null;
    return [
      id,
      `ORDER-DEMO-${String(id).padStart(8, '0')}`,
      (id * 17) % USER_COUNT + 1,
      orderType,
      totalCents,
      totalPoints,
      status,
      status === 'PAID' ? 'COMPLETED' : orderType === 'PRODUCT' ? 'PENDING' : 'NOT_REQUIRED',
      paymentNo,
      status === 'CANCELLED' ? (id % 2 === 0 ? 'USER_CANCELLED' : 'PAYMENT_TIMEOUT') : null,
      paidAt,
      cancelledAt,
      iso(createdAt),
      iso(status === 'PAID' ? Date.parse(`${paidAt}Z`) : createdAt + 120_000)
    ];
  }
);

await writeCsv(
  'order_item',
  ['id', 'order_id', 'item_type', 'ref_id', 'sku_id', 'title', 'quantity', 'unit_price_cents', 'unit_points'],
  ORDER_COUNT,
  (id) => {
    const orderType = id % 20 < 14 ? 'PRODUCT' : id % 20 < 17 ? 'VIP' : 'POINTS';
    const skuId = orderType === 'PRODUCT' ? id % products.length + 1 : null;
    const title = orderType === 'PRODUCT' ? products[skuId - 1][0] : orderType === 'VIP' ? 'VIP会员' : works[id % works.length][0];
    return [
      id,
      id,
      orderType,
      orderType === 'POINTS' ? id % works.length + 1 : skuId,
      skuId,
      title,
      1,
      orderType === 'PRODUCT' ? 1_900 + (skuId % 12) * 500 : orderType === 'VIP' ? 2_500 + (id % 3) * 2_500 : 0,
      orderType === 'POINTS' ? 10 + (id % 5) * 5 : 0
    ];
  }
);

const monetaryOrderIds = Array.from({ length: ORDER_COUNT }, (_, index) => index + 1).filter((id) => id % 20 < 17);
await writeCsv(
  'payment',
  ['id', 'payment_no', 'order_no', 'user_id', 'amount_cents', 'channel', 'status', 'failure_code',
    'attempt_count', 'created_at', 'updated_at', 'confirmed_at'],
  monetaryOrderIds.length,
  (paymentId) => {
    const orderId = monetaryOrderIds[paymentId - 1];
    const random = deterministic(orderId * 7919);
    const orderStatus = random < 0.76 ? 'PAID' : random < 0.88 ? 'CANCELLED' : 'PENDING_PAYMENT';
    const paymentStatus = orderStatus === 'PAID' ? 'CONFIRMED' : orderStatus === 'CANCELLED' ? 'FAILED' : orderId % 2 === 0 ? 'PROCESSING' : 'CREATED';
    const createdAt = NOW - ((orderId * 53) % 180) * DAY_MS - (orderId % 86_400) * 1_000;
    const confirmedAt = paymentStatus === 'CONFIRMED' ? createdAt + 60_000 + (orderId % 600) * 1_000 : null;
    const orderType = orderId % 20 < 14 ? 'PRODUCT' : 'VIP';
    const amount = orderType === 'VIP' ? 2_500 + (orderId % 3) * 2_500 : 1_900 + (orderId % 12) * 500;
    return [
      paymentId,
      `PAY-DEMO-${String(orderId).padStart(8, '0')}`,
      `ORDER-DEMO-${String(orderId).padStart(8, '0')}`,
      (orderId * 17) % USER_COUNT + 1,
      amount,
      orderId % 3 === 0 ? 'ALIPAY' : orderId % 3 === 1 ? 'WECHAT' : 'BALANCE',
      paymentStatus,
      paymentStatus === 'FAILED' ? (orderId % 2 === 0 ? 'USER_CANCELLED' : 'CHANNEL_TIMEOUT') : null,
      paymentStatus === 'FAILED' ? 2 : 1,
      iso(createdAt),
      iso(confirmedAt ?? createdAt + 120_000),
      confirmedAt ? iso(confirmedAt) : null
    ];
  }
);

await writeCsv('points_ledger', ['id', 'user_id', 'amount', 'reason', 'created_at'], POINTS_LEDGER_COUNT, (id) => {
  const positive = id % 5 !== 0;
  return [
    id,
    (id * 29) % USER_COUNT + 1,
    positive ? 5 + (id % 4) * 5 : -(10 + (id % 3) * 5),
    positive ? (id % 2 === 0 ? 'CHECK_IN' : 'ORDER_REWARD') : 'CHAPTER_PURCHASE',
    iso(NOW - ((id * 19) % 180) * DAY_MS)
  ];
});

await writeCsv(
  'reading_progress',
  ['id', 'user_id', 'work_id', 'chapter_id', 'chapter_no', 'progress_percent', 'updated_at'],
  READING_COUNT,
  (id) => {
    const workId = Math.floor((id - 1) / USER_COUNT) + 1;
    const progress = Math.min(100, 5 + ((id * 31) % 106));
    return [
      id,
      (id - 1) % USER_COUNT + 1,
      workId,
      workId * 100 + (id % 20) + 1,
      (id % 20) + 1,
      progress,
      iso(NOW - ((id * 23) % 180) * DAY_MS)
    ];
  }
);

const files = [
  'app_user', 'work', 'product', 'sku', 'orders', 'order_item', 'payment', 'points_ledger', 'reading_progress'
];
const hashes = Object.fromEntries(files.map((name) => {
  const contents = readFileSync(resolve(outputDirectory, `${name}.csv`));
  return [name, createHash('sha256').update(contents).digest('hex')];
}));

const manifest = {
  version: 1,
  seed: 'gray-analytics-20260729',
  generatedAt: '2026-07-29T12:00:00Z',
  encoding: 'UTF-8',
  rows: {
    app_user: USER_COUNT,
    work: works.length,
    product: products.length,
    sku: products.length,
    orders: ORDER_COUNT,
    order_item: ORDER_COUNT,
    payment: monetaryOrderIds.length,
    points_ledger: POINTS_LEDGER_COUNT,
    reading_progress: READING_COUNT
  },
  sha256: hashes
};
writeFileSync(resolve(outputDirectory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`Generated deterministic UTF-8 analytics data in ${outputDirectory}.`);
