import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('analytics compose isolates Hadoop services and binds every UI to loopback', async () => {
  const compose = await read('docker-compose.analytics.yml');

  for (const service of [
    'analytics-namenode',
    'analytics-datanode',
    'analytics-resourcemanager',
    'analytics-nodemanager',
    'analytics-historyserver',
    'analytics-spark-history',
    'analytics-spark-thrift',
    'analytics-superset-db',
    'analytics-superset'
  ]) {
    assert.match(compose, new RegExp(`  ${service}:`));
  }
  for (const mapping of ['9870:9870', '8088:8088', '18080:18080', '19888:19888']) {
    assert.match(compose, new RegExp(`127\\.0\\.0\\.1:${mapping}`));
  }
  assert.match(compose, /127\.0\.0\.1:\$\{ANALYTICS_SUPERSET_PORT:-8089\}:8088/);
  assert.doesNotMatch(compose, /-\s+"(?:0\.0\.0\.0:)?(?:9870|8088|18080|19888|8089):/);
  assert.match(compose, /HADOOP_VERSION: "3\.5\.0"/);
  assert.match(compose, /SPARK_VERSION: "4\.1\.2"/);
  assert.match(compose, /SUPERSET_VERSION: "6\.0\.0"/);
  assert.match(compose, /profiles: \["analytics"\]/);
  assert.match(compose, /condition: service_healthy/);
});

test('Hadoop is a single-replica local YARN cluster with bounded resources', async () => {
  const hdfs = await read('deploy/analytics/hadoop/config/hdfs-site.xml');
  const yarn = await read('deploy/analytics/hadoop/config/yarn-site.xml');
  const compose = await read('docker-compose.analytics.yml');

  assert.match(hdfs, /<name>dfs\.replication<\/name>\s*<value>1<\/value>/);
  assert.match(hdfs, /analytics-namenode:8020/);
  assert.match(yarn, /analytics-resourcemanager/);
  assert.match(yarn, /mapreduce_shuffle/);
  assert.match(yarn, /<name>yarn\.nodemanager\.resource\.memory-mb<\/name>\s*<value>4096<\/value>/);
  assert.equal((compose.match(/mem_limit:/g) ?? []).length, 10);
});

test('analytics extraction excludes credentials and publishes staged HDFS data atomically', async () => {
  const job = await read('deploy/analytics/jobs/gray_analytics.py');
  const control = await read('deploy/analytics/control.mjs');

  for (const forbidden of ['password_hash', 'token_hash', 'password_reset_token', 'auth_session', 'chapter_content']) {
    assert.doesNotMatch(job, new RegExp(forbidden));
  }
  assert.match(job, /\/gray\/staging\/\{run_id\}/);
  assert.match(job, /filesystem\.rename\(current_path, archive_path\)/);
  assert.match(job, /filesystem\.rename\(staging_path, current_path\)/);
  assert.match(job, /filesystem\.rename\(archive_path, current_path\)/);
  assert.match(job, /result_counts_json string/);
  assert.match(job, /schema_json string/);
  assert.match(job, /written_count != expected_count/);
  assert.match(control, /GRANT SELECT \(\$\{columns/);
  assert.doesNotMatch(control, /GRANT ALL|--password=/i);
  assert.match(control, /MYSQL_PWD="\$MYSQL_ROOT_PASSWORD"/);
  assert.match(control, /CREATE TABLE analytics_write_probe/);
  assert.match(control, /assert_true/);
  assert.match(control, /result_counts_json/);
  assert.match(control, /schema_json/);
});

test('demo data is deterministic, UTF-8, isolated, and large enough for local analysis', async () => {
  const generator = await read('deploy/analytics/generate-demo-data.mjs');
  const ignore = await read('.gitignore');

  assert.match(generator, /const USER_COUNT = 10_000/);
  assert.match(generator, /const ORDER_COUNT = 100_000/);
  assert.match(generator, /const READING_COUNT = 150_000/);
  assert.match(generator, /seed: 'gray-analytics-20260729'/);
  assert.match(generator, /encoding: 'UTF-8'/);
  assert.match(generator, /星轨书店的魔女/);
  assert.match(generator, /createWriteStream\(path, \{ encoding: 'utf8' \}\)/);
  assert.match(ignore, /deploy\/analytics\/generated\//);
});

test('Superset bootstrap provisions the requested metrics, filters, and dashboard', async () => {
  const bootstrap = await read('deploy/analytics/superset/bootstrap.py');
  const image = await read('deploy/analytics/docker/superset.Dockerfile');

  for (const label of [
    '订单数',
    '已支付订单',
    '营业额',
    '支付成功率',
    '阅读用户数',
    '平均阅读进度',
    '每日订单与营业额',
    '订单类型和状态分布',
    '商品销量与营业额排行',
    '支付渠道及失败原因',
    '作品与分类阅读完成度',
    '积分获取和使用情况',
    '当前数据'
  ]) {
    assert.match(bootstrap, new RegExp(label));
  }
  for (const filter of ['日期', '订单类型', '作品分类']) {
    assert.match(bootstrap, new RegExp(`"name": "${filter}"`));
  }
  assert.match(bootstrap, /DASHBOARD_SLUG = "gray-local-analytics"/);
  assert.match(
    bootstrap,
    /DATABASE_URI = "hive:\/\/hive@analytics-spark-thrift:10000\/gray_analytics"/,
    'Superset 6 must use the PyHive dialect while querying Spark Thrift Server'
  );
  assert.match(
    bootstrap,
    /"count": \([^,\n]+, "COUNT\(\*\)"\)/,
    'the time filter query requires a count metric on its dataset'
  );
  assert.match(bootstrap, /SUM\(revenue_cents\) \/ 100\.0/);
  assert.match(bootstrap, /y_axis_format=",\.2f"/);
  assert.doesNotMatch(bootstrap, /y_axis_format="¥,\.2f"/);
  assert.match(image, /PyHive==0\.7\.0/);
});

test('analytics lifecycle commands and local runbook stay in sync', async () => {
  const packageJson = JSON.parse(await read('package.json'));
  const runbook = await read('docs/analytics-local.md');

  for (const command of ['setup', 'up', 'refresh', 'demo', 'verify', 'down']) {
    assert.equal(packageJson.scripts[`analytics:${command}`], `node deploy/analytics/control.mjs ${command}`);
    assert.match(runbook, new RegExp(`npm run analytics:${command}`));
  }
  assert.match(runbook, /仅限本地/);
  assert.match(runbook, /不会修改 MySQL/);
  assert.match(runbook, /127\.0\.0\.1:8089/);
});
