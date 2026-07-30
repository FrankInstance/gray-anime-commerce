import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const analyticsDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(analyticsDirectory, '..', '..');
const secretsDirectory = resolve(repositoryRoot, '.secrets');
const secretsPath = resolve(secretsDirectory, 'analytics.env');
const generatedDirectory = resolve(analyticsDirectory, 'generated');
const portOptionIndex = process.argv.indexOf('--superset-port');
const requestedSupersetPort = portOptionIndex >= 0 ? process.argv[portOptionIndex + 1] : undefined;

const analyticsServices = [
  'analytics-namenode',
  'analytics-datanode',
  'analytics-resourcemanager',
  'analytics-nodemanager',
  'analytics-historyserver',
  'analytics-spark-history',
  'analytics-spark-thrift',
  'analytics-superset-db',
  'analytics-superset'
];

function parseEnv(contents) {
  return Object.fromEntries(contents.split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const separator = line.indexOf('=');
      if (separator < 1) throw new Error(`Invalid analytics environment entry: ${line}`);
      return [line.slice(0, separator), line.slice(separator + 1)];
    }));
}

function createSecretsIfMissing() {
  mkdirSync(secretsDirectory, { recursive: true });
  mkdirSync(generatedDirectory, { recursive: true });

  if (!existsSync(secretsPath)) {
    const values = {
      ANALYTICS_MYSQL_PASSWORD: randomBytes(32).toString('hex'),
      ANALYTICS_SUPERSET_SECRET_KEY: randomBytes(48).toString('hex'),
      ANALYTICS_SUPERSET_ADMIN_USERNAME: 'admin',
      ANALYTICS_SUPERSET_ADMIN_PASSWORD: randomBytes(24).toString('base64url'),
      ANALYTICS_SUPERSET_ADMIN_EMAIL: 'admin@gray.local',
      ANALYTICS_SUPERSET_DB_PASSWORD: randomBytes(32).toString('hex'),
      ANALYTICS_SUPERSET_PORT: requestedSupersetPort ?? '8089'
    };
    const contents = [
      '# Generated locally. Do not commit or reuse these values in production.',
      ...Object.entries(values).map(([key, value]) => `${key}=${value}`),
      ''
    ].join('\n');
    writeFileSync(secretsPath, contents, { encoding: 'utf8', mode: 0o600 });
    console.log(`Generated local analytics secrets at ${secretsPath}.`);
  }

  let secretContents = readFileSync(secretsPath, 'utf8');
  let values = parseEnv(secretContents);
  if (!values.ANALYTICS_SUPERSET_PORT) {
    const port = requestedSupersetPort ?? '8089';
    secretContents = `${secretContents.trimEnd()}\nANALYTICS_SUPERSET_PORT=${port}\n`;
    writeFileSync(secretsPath, secretContents, { encoding: 'utf8', mode: 0o600 });
    values = parseEnv(secretContents);
  } else if (requestedSupersetPort && values.ANALYTICS_SUPERSET_PORT !== requestedSupersetPort) {
    throw new Error(
      `ANALYTICS_SUPERSET_PORT is already ${values.ANALYTICS_SUPERSET_PORT} in ${secretsPath}. ` +
      'Edit the ignored local file if you intentionally want to change it.'
    );
  }
  for (const name of [
    'ANALYTICS_MYSQL_PASSWORD',
    'ANALYTICS_SUPERSET_SECRET_KEY',
    'ANALYTICS_SUPERSET_ADMIN_PASSWORD',
    'ANALYTICS_SUPERSET_DB_PASSWORD'
  ]) {
    if (!values[name] || !/^[A-Za-z0-9_-]{32,}$/.test(values[name])) {
      throw new Error(`${name} is missing or unsafe in ${secretsPath}.`);
    }
  }
  const supersetPort = Number(values.ANALYTICS_SUPERSET_PORT);
  if (!Number.isInteger(supersetPort) || supersetPort < 1024 || supersetPort > 65535) {
    throw new Error(`ANALYTICS_SUPERSET_PORT must be an integer from 1024 to 65535 in ${secretsPath}.`);
  }
  return values;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: repositoryRoot,
    encoding: 'utf8',
    input: options.input,
    env: options.env ? { ...process.env, ...options.env } : process.env,
    stdio: options.capture ? ['pipe', 'pipe', 'pipe'] : [options.input ? 'pipe' : 'inherit', 'inherit', 'inherit']
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    if (options.capture) {
      process.stderr.write(result.stdout ?? '');
      process.stderr.write(result.stderr ?? '');
    }
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}.`);
  }
  return result;
}

function compose(args, options = {}) {
  return run('docker', [
    'compose',
    '--env-file', secretsPath,
    '-f', 'docker-compose.yml',
    '-f', 'docker-compose.analytics.yml',
    '--profile', 'analytics',
    ...args
  ], options);
}

function requireDocker() {
  const result = run('docker', ['version', '--format', '{{.Server.Version}}'], {
    capture: true,
    allowFailure: true
  });
  if (result.status !== 0) {
    throw new Error('Docker Desktop is not running. Start Docker Desktop and run the command again.');
  }
}

function provisionReadOnlyUser(values) {
  const password = values.ANALYTICS_MYSQL_PASSWORD;
  if (!/^[a-f0-9]{64}$/.test(password)) {
    throw new Error('The generated MySQL analytics password failed validation.');
  }

  const grants = {
    app_user: ['id', 'status', 'vip_until', 'created_at'],
    work: ['id', 'title', 'work_type', 'category', 'status'],
    product: ['id', 'title', 'product_type', 'status'],
    sku: ['id', 'product_id', 'sku_name', 'price_cents', 'status'],
    orders: ['id', 'order_no', 'user_id', 'order_type', 'total_cents', 'total_points', 'status',
      'fulfillment_status', 'payment_no', 'cancel_reason', 'paid_at', 'cancelled_at', 'created_at', 'updated_at'],
    order_item: ['id', 'order_id', 'item_type', 'ref_id', 'sku_id', 'title', 'quantity', 'unit_price_cents', 'unit_points'],
    payment: ['id', 'payment_no', 'order_no', 'user_id', 'amount_cents', 'channel', 'status',
      'failure_code', 'attempt_count', 'created_at', 'updated_at', 'confirmed_at'],
    points_ledger: ['id', 'user_id', 'amount', 'reason', 'created_at'],
    reading_progress: ['id', 'user_id', 'work_id', 'chapter_id', 'chapter_no', 'progress_percent', 'updated_at']
  };

  const sql = [
    "CREATE USER IF NOT EXISTS 'gray_analytics'@'%' IDENTIFIED BY '" + password + "';",
    "ALTER USER 'gray_analytics'@'%' IDENTIFIED BY '" + password + "';",
    "REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'gray_analytics'@'%';",
    ...Object.entries(grants).map(([table, columns]) =>
      `GRANT SELECT (${columns.map((column) => `\`${column}\``).join(', ')}) ON \`gray_anime\`.\`${table}\` TO 'gray_analytics'@'%';`
    ),
    "FLUSH PRIVILEGES;",
    ''
  ].join('\n');

  compose([
    'exec', '-T', 'mysql', 'sh', '-c',
    'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --user=root --host=127.0.0.1 --default-character-set=utf8mb4'
  ], { input: sql });
  console.log('Provisioned the local read-only MySQL analytics account.');
}

function setup() {
  const values = createSecretsIfMissing();
  requireDocker();
  compose(['up', '-d', '--wait', 'mysql']);
  provisionReadOnlyUser(values);
  console.log('Analytics setup is ready.');
}

function up() {
  const values = createSecretsIfMissing();
  requireDocker();
  compose(['up', '-d', '--wait', 'mysql']);
  provisionReadOnlyUser(values);
  compose(['up', '-d', '--build', '--wait', ...analyticsServices]);
  console.log('Local analytics services are healthy.');
  console.log(`Superset: http://127.0.0.1:${values.ANALYTICS_SUPERSET_PORT}`);
  console.log('HDFS: http://127.0.0.1:9870');
  console.log('YARN: http://127.0.0.1:8088');
}

function applyCatalog() {
  compose([
    'exec', '-T', 'analytics-spark-thrift',
    '/opt/spark/bin/beeline',
    '-u', 'jdbc:hive2://127.0.0.1:10000/default',
    '-n', 'hive',
    '--silent=true',
    '-f', '/opt/gray-analytics/catalog.sql'
  ]);
}

function bootstrapSuperset() {
  compose([
    'exec', '-T', 'analytics-superset',
    '/app/.venv/bin/python',
    '/opt/gray-analytics/superset/bootstrap.py'
  ]);
}

function uploadDemoData() {
  const manifest = JSON.parse(readFileSync(resolve(generatedDirectory, 'manifest.json'), 'utf8'));
  if (!/^[A-Za-z0-9_-]+$/.test(manifest.seed)) {
    throw new Error('The generated demo seed is unsafe for use in an HDFS path.');
  }
  const hdfsInput = `/gray/demo-input/${manifest.seed}`;
  compose([
    'run', '--rm', '--no-deps',
    '--entrypoint', '/bin/bash',
    'analytics-etl',
    '-lc',
    `set -Eeuo pipefail
hdfs dfs -mkdir -p '${hdfsInput}'
hdfs dfs -put -f /opt/gray-analytics/generated/*.csv '${hdfsInput}/'
hdfs dfs -put -f /opt/gray-analytics/generated/manifest.json '${hdfsInput}/manifest.json'`
  ]);
  return `hdfs://${hdfsInput}`;
}

function runAnalytics(mode) {
  const values = createSecretsIfMissing();
  requireDocker();
  let demoInput;
  if (mode === 'demo') {
    run(process.execPath, [resolve(analyticsDirectory, 'generate-demo-data.mjs')]);
    demoInput = uploadDemoData();
  }
  const args = ['run', '--rm', '--no-deps', 'analytics-etl', 'etl', '--mode', mode];
  if (mode === 'demo') {
    args.push('--input', demoInput);
  }
  compose(['stop', 'analytics-spark-thrift']);
  let jobError;
  try {
    compose(args);
  } catch (error) {
    jobError = error;
  } finally {
    compose(['up', '-d', '--no-deps', '--wait', 'analytics-spark-thrift']);
  }
  if (jobError) {
    throw jobError;
  }
  applyCatalog();
  bootstrapSuperset();
  console.log(`${mode === 'demo' ? 'Demo' : 'MySQL'} analytics data was published successfully.`);
  console.log(
    `Open http://127.0.0.1:${values.ANALYTICS_SUPERSET_PORT} ` +
    'and use the credentials in .secrets/analytics.env.'
  );
}

function verify() {
  const values = createSecretsIfMissing();
  requireDocker();
  compose(['config', '--quiet']);
  compose(['exec', '-T', 'analytics-namenode', 'hdfs', 'dfs', '-test', '-e', '/gray/warehouse/current/meta/analytics_run']);
  const sparkVerificationSql = [
    'SELECT data_mode, run_id, generated_at,',
    'LENGTH(source_counts_json) AS source_meta,',
    'LENGTH(result_counts_json) AS result_meta,',
    'LENGTH(schema_json) AS schema_meta FROM analytics_run;',
    "SELECT assert_true((SELECT COUNT(*) FROM ods_orders) =",
    "CAST(get_json_object(source_counts_json, '$.orders') AS BIGINT),",
    "'ODS order count mismatch') FROM analytics_run;",
    "SELECT assert_true(schema_json NOT RLIKE '(?i)(email|password|token|chapter_content)',",
    "'Sensitive field found in analytics schema') FROM analytics_run;",
    'SELECT COUNT(*) AS daily_rows FROM dm_daily_business;'
  ].join(' ');
  compose([
    'exec', '-T', 'analytics-spark-thrift',
    '/opt/spark/bin/beeline',
    '-u', 'jdbc:hive2://127.0.0.1:10000/gray_analytics',
    '-n', 'hive',
    '--silent=true',
    '--outputformat=csv2',
    '-e', sparkVerificationSql
  ]);

  const writeProbeScript = [
    `MYSQL_PWD='${values.ANALYTICS_MYSQL_PASSWORD}'`,
    'export MYSQL_PWD',
    "exec mysql --user=gray_analytics --host=127.0.0.1 --database=gray_anime --execute='CREATE TABLE analytics_write_probe(id INT)'",
    ''
  ].join('\n');
  const writeProbe = compose([
    'exec', '-T', 'mysql', 'sh', '-s'
  ], { input: writeProbeScript, capture: true, allowFailure: true });
  if (writeProbe.status === 0) {
    throw new Error('The analytics MySQL account unexpectedly obtained write access.');
  }

  const superset = run(
    'curl.exe',
    ['--fail', '--silent', `http://127.0.0.1:${values.ANALYTICS_SUPERSET_PORT}/health`],
    {
    capture: true,
    allowFailure: true
    }
  );
  if (superset.status !== 0 || !superset.stdout.includes('OK')) {
    throw new Error('Superset health verification failed.');
  }
  console.log('Analytics verification passed, including the MySQL write-denial check.');
}

function down() {
  createSecretsIfMissing();
  requireDocker();
  compose(['stop', ...analyticsServices]);
  console.log('Stopped analytics services. MySQL and analytics volumes were preserved.');
}

const command = process.argv[2];
try {
  switch (command) {
    case 'setup':
      setup();
      break;
    case 'up':
      up();
      break;
    case 'refresh':
      runAnalytics('mysql');
      break;
    case 'demo':
      runAnalytics('demo');
      break;
    case 'verify':
      verify();
      break;
    case 'down':
      down();
      break;
    default:
      throw new Error(
        'Usage: node deploy/analytics/control.mjs {setup|up|refresh|demo|verify|down} ' +
        '[--superset-port <1024-65535>]'
      );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
