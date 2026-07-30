#!/usr/bin/env python3
import argparse
import json
import os
import sys
import uuid
from datetime import datetime, timezone

from pyspark.sql import SparkSession
from pyspark.sql.types import (
    IntegerType,
    LongType,
    StringType,
    StructField,
    StructType,
    TimestampType,
)


SOURCE_COLUMNS = {
    "app_user": ["id", "status", "vip_until", "created_at"],
    "work": ["id", "title", "work_type", "category", "status"],
    "product": ["id", "title", "product_type", "status"],
    "sku": ["id", "product_id", "sku_name", "price_cents", "status"],
    "orders": [
        "id", "order_no", "user_id", "order_type", "total_cents", "total_points", "status",
        "fulfillment_status", "payment_no", "cancel_reason", "paid_at", "cancelled_at",
        "created_at", "updated_at",
    ],
    "order_item": [
        "id", "order_id", "item_type", "ref_id", "sku_id", "title", "quantity",
        "unit_price_cents", "unit_points",
    ],
    "payment": [
        "id", "payment_no", "order_no", "user_id", "amount_cents", "channel", "status",
        "failure_code", "attempt_count", "created_at", "updated_at", "confirmed_at",
    ],
    "points_ledger": ["id", "user_id", "amount", "reason", "created_at"],
    "reading_progress": [
        "id", "user_id", "work_id", "chapter_id", "chapter_no", "progress_percent", "updated_at",
    ],
}

SCHEMAS = {
    "app_user": StructType([
        StructField("id", LongType(), False),
        StructField("status", StringType(), False),
        StructField("vip_until", TimestampType(), True),
        StructField("created_at", TimestampType(), False),
    ]),
    "work": StructType([
        StructField("id", LongType(), False),
        StructField("title", StringType(), False),
        StructField("work_type", StringType(), False),
        StructField("category", StringType(), False),
        StructField("status", StringType(), False),
    ]),
    "product": StructType([
        StructField("id", LongType(), False),
        StructField("title", StringType(), False),
        StructField("product_type", StringType(), False),
        StructField("status", StringType(), False),
    ]),
    "sku": StructType([
        StructField("id", LongType(), False),
        StructField("product_id", LongType(), False),
        StructField("sku_name", StringType(), False),
        StructField("price_cents", IntegerType(), False),
        StructField("status", StringType(), False),
    ]),
    "orders": StructType([
        StructField("id", LongType(), False),
        StructField("order_no", StringType(), False),
        StructField("user_id", LongType(), False),
        StructField("order_type", StringType(), False),
        StructField("total_cents", IntegerType(), False),
        StructField("total_points", IntegerType(), False),
        StructField("status", StringType(), False),
        StructField("fulfillment_status", StringType(), False),
        StructField("payment_no", StringType(), True),
        StructField("cancel_reason", StringType(), True),
        StructField("paid_at", TimestampType(), True),
        StructField("cancelled_at", TimestampType(), True),
        StructField("created_at", TimestampType(), False),
        StructField("updated_at", TimestampType(), False),
    ]),
    "order_item": StructType([
        StructField("id", LongType(), False),
        StructField("order_id", LongType(), False),
        StructField("item_type", StringType(), False),
        StructField("ref_id", LongType(), True),
        StructField("sku_id", LongType(), True),
        StructField("title", StringType(), False),
        StructField("quantity", IntegerType(), False),
        StructField("unit_price_cents", IntegerType(), False),
        StructField("unit_points", IntegerType(), False),
    ]),
    "payment": StructType([
        StructField("id", LongType(), False),
        StructField("payment_no", StringType(), False),
        StructField("order_no", StringType(), False),
        StructField("user_id", LongType(), False),
        StructField("amount_cents", IntegerType(), False),
        StructField("channel", StringType(), False),
        StructField("status", StringType(), False),
        StructField("failure_code", StringType(), True),
        StructField("attempt_count", IntegerType(), False),
        StructField("created_at", TimestampType(), False),
        StructField("updated_at", TimestampType(), False),
        StructField("confirmed_at", TimestampType(), True),
    ]),
    "points_ledger": StructType([
        StructField("id", LongType(), False),
        StructField("user_id", LongType(), False),
        StructField("amount", IntegerType(), False),
        StructField("reason", StringType(), False),
        StructField("created_at", TimestampType(), False),
    ]),
    "reading_progress": StructType([
        StructField("id", LongType(), False),
        StructField("user_id", LongType(), False),
        StructField("work_id", LongType(), False),
        StructField("chapter_id", LongType(), False),
        StructField("chapter_no", IntegerType(), False),
        StructField("progress_percent", IntegerType(), False),
        StructField("updated_at", TimestampType(), False),
    ]),
}


def parse_args():
    parser = argparse.ArgumentParser(description="Build the Gray local analytics warehouse.")
    parser.add_argument("--mode", choices=["demo", "mysql"], required=True)
    parser.add_argument("--input", default=os.environ.get("ANALYTICS_GENERATED_DIR", "/opt/gray-analytics/generated"))
    return parser.parse_args()


def load_demo(spark, input_directory):
    manifest_path = os.path.join(input_directory, "manifest.json")
    manifest_row = (
        spark.read
        .option("multiLine", True)
        .json(manifest_path)
        .first()
    )
    if manifest_row is None:
        raise ValueError("Demo manifest is empty.")
    manifest = manifest_row.asDict(recursive=True)
    if manifest.get("encoding") != "UTF-8":
        raise ValueError("Demo manifest must declare UTF-8 encoding.")

    frames = {}
    for name, schema in SCHEMAS.items():
        path = os.path.join(input_directory, f"{name}.csv")
        frame = (
            spark.read
            .option("header", True)
            .option("mode", "FAILFAST")
            .option("encoding", "UTF-8")
            .option("timestampFormat", "yyyy-MM-dd HH:mm:ss")
            .schema(schema)
            .csv(path)
        )
        expected = int(manifest["rows"][name])
        actual = frame.count()
        if actual != expected:
            raise ValueError(f"{name} row count mismatch: expected {expected}, got {actual}")
        frames[name] = frame
    return frames


def load_mysql(spark):
    jdbc_url = os.environ["ANALYTICS_MYSQL_URL"]
    jdbc_user = os.environ["ANALYTICS_MYSQL_USER"]
    jdbc_password = os.environ["ANALYTICS_MYSQL_PASSWORD"]
    frames = {}
    for table, columns in SOURCE_COLUMNS.items():
        projection = ", ".join(f"`{column}`" for column in columns)
        query = f"(SELECT {projection} FROM `{table}`) AS analytics_source"
        frames[table] = (
            spark.read.format("jdbc")
            .option("url", jdbc_url)
            .option("dbtable", query)
            .option("user", jdbc_user)
            .option("password", jdbc_password)
            .option("driver", "com.mysql.cj.jdbc.Driver")
            .option("fetchsize", "1000")
            .load()
        )
    return frames


def build_marts(spark, frames):
    for name, frame in frames.items():
        frame.createOrReplaceTempView(name)

    daily_business = spark.sql("""
        WITH order_daily AS (
          SELECT
            CAST(created_at AS DATE) AS metric_date,
            COUNT(*) AS order_count,
            SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END) AS paid_order_count,
            SUM(CASE WHEN status = 'PAID' THEN total_cents ELSE 0 END) AS revenue_cents,
            AVG(CASE WHEN status = 'PAID' AND total_cents > 0 THEN total_cents END) AS avg_paid_order_cents
          FROM orders
          GROUP BY CAST(created_at AS DATE)
        ),
        payment_daily AS (
          SELECT
            CAST(created_at AS DATE) AS metric_date,
            SUM(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed_payments,
            COUNT(*) AS payment_count
          FROM payment
          GROUP BY CAST(created_at AS DATE)
        ),
        reading_daily AS (
          SELECT
            CAST(updated_at AS DATE) AS metric_date,
            COUNT(DISTINCT user_id) AS active_reader_count,
            AVG(progress_percent) AS avg_reading_progress
          FROM reading_progress
          GROUP BY CAST(updated_at AS DATE)
        ),
        dates AS (
          SELECT metric_date FROM order_daily
          UNION
          SELECT metric_date FROM payment_daily
          UNION
          SELECT metric_date FROM reading_daily
        )
        SELECT
          dates.metric_date,
          COALESCE(o.order_count, 0) AS order_count,
          COALESCE(o.paid_order_count, 0) AS paid_order_count,
          COALESCE(o.revenue_cents, 0) AS revenue_cents,
          COALESCE(o.avg_paid_order_cents, 0.0) AS avg_paid_order_cents,
          CASE WHEN COALESCE(p.payment_count, 0) = 0 THEN 0.0
               ELSE p.confirmed_payments / p.payment_count END AS payment_success_rate,
          COALESCE(r.active_reader_count, 0) AS active_reader_count,
          COALESCE(r.avg_reading_progress, 0.0) AS avg_reading_progress
        FROM dates
        LEFT JOIN order_daily o ON dates.metric_date = o.metric_date
        LEFT JOIN payment_daily p ON dates.metric_date = p.metric_date
        LEFT JOIN reading_daily r ON dates.metric_date = r.metric_date
        ORDER BY dates.metric_date
    """)

    order_distribution = spark.sql("""
        SELECT
          CAST(created_at AS DATE) AS metric_date,
          order_type,
          status AS order_status,
          COUNT(*) AS order_count,
          SUM(CASE WHEN status = 'PAID' THEN total_cents ELSE 0 END) AS revenue_cents
        FROM orders
        GROUP BY CAST(created_at AS DATE), order_type, status
    """)

    product_performance = spark.sql("""
        SELECT
          p.id AS product_id,
          p.title AS product_title,
          p.product_type,
          COUNT(DISTINCT CASE WHEN o.status = 'PAID' THEN o.id END) AS paid_order_count,
          SUM(CASE WHEN o.status = 'PAID' THEN oi.quantity ELSE 0 END) AS units_sold,
          SUM(CASE WHEN o.status = 'PAID' THEN oi.quantity * oi.unit_price_cents ELSE 0 END) AS revenue_cents
        FROM product p
        JOIN sku s ON s.product_id = p.id
        LEFT JOIN order_item oi ON oi.sku_id = s.id
        LEFT JOIN orders o ON o.id = oi.order_id
        GROUP BY p.id, p.title, p.product_type
    """)

    payment_quality = spark.sql("""
        SELECT
          CAST(created_at AS DATE) AS metric_date,
          channel,
          status AS payment_status,
          COALESCE(failure_code, 'NONE') AS failure_code,
          COUNT(*) AS payment_count,
          SUM(amount_cents) AS amount_cents
        FROM payment
        GROUP BY CAST(created_at AS DATE), channel, status, COALESCE(failure_code, 'NONE')
    """)

    content_engagement = spark.sql("""
        SELECT
          w.id AS work_id,
          w.title AS work_title,
          w.work_type,
          w.category,
          COUNT(DISTINCT rp.user_id) AS reader_count,
          AVG(rp.progress_percent) AS avg_progress_percent,
          SUM(CASE WHEN rp.progress_percent >= 90 THEN 1 ELSE 0 END) AS completed_reader_count
        FROM work w
        LEFT JOIN reading_progress rp ON rp.work_id = w.id
        GROUP BY w.id, w.title, w.work_type, w.category
    """)

    points_flow = spark.sql("""
        SELECT
          CAST(created_at AS DATE) AS metric_date,
          reason,
          CASE WHEN amount >= 0 THEN 'EARNED' ELSE 'SPENT' END AS direction,
          COUNT(*) AS entry_count,
          SUM(ABS(amount)) AS points_amount
        FROM points_ledger
        GROUP BY CAST(created_at AS DATE), reason, CASE WHEN amount >= 0 THEN 'EARNED' ELSE 'SPENT' END
    """)

    return {
        "dm_daily_business": daily_business,
        "dm_order_distribution": order_distribution,
        "dm_product_performance": product_performance,
        "dm_payment_quality": payment_quality,
        "dm_content_engagement": content_engagement,
        "dm_points_flow": points_flow,
    }


def write_verified_parquet(spark, frame, path, expected_count):
    frame.write.mode("overwrite").parquet(path)
    written_count = spark.read.parquet(path).count()
    if written_count != expected_count:
        raise ValueError(
            f"Parquet row count mismatch at {path}: expected {expected_count}, got {written_count}"
        )


def publish(spark, frames, marts, mode, run_id):
    staging_root = f"/gray/staging/{run_id}"
    current_root = "/gray/warehouse/current"
    archive_root = "/gray/warehouse/archive"
    source_counts = {}
    result_counts = {}
    schema_snapshot = {}

    for name, frame in frames.items():
        expected_count = frame.count()
        source_counts[name] = expected_count
        schema_snapshot[f"ods.{name}"] = frame.schema.jsonValue()
        write_verified_parquet(
            spark,
            frame,
            f"{staging_root}/ods/{name}",
            expected_count,
        )

    for name, frame in marts.items():
        if "metric_date" in frame.columns and frame.filter("metric_date IS NULL").limit(1).count() > 0:
            raise ValueError(f"{name} contains a null metric_date")
        expected_count = frame.count()
        result_counts[name] = expected_count
        schema_snapshot[f"dm.{name}"] = frame.schema.jsonValue()
        write_verified_parquet(
            spark,
            frame,
            f"{staging_root}/dm/{name}",
            expected_count,
        )

    run_frame = spark.createDataFrame([(
        run_id,
        "DEMO" if mode == "demo" else "LOCAL_MYSQL",
        datetime.now(timezone.utc).replace(tzinfo=None),
        json.dumps(source_counts, sort_keys=True, separators=(",", ":")),
        json.dumps(result_counts, sort_keys=True, separators=(",", ":")),
        json.dumps(schema_snapshot, sort_keys=True, separators=(",", ":")),
    )], (
        "run_id string, data_mode string, generated_at timestamp, "
        "source_counts_json string, result_counts_json string, schema_json string"
    ))
    run_frame.write.mode("overwrite").parquet(f"{staging_root}/meta/analytics_run")

    jvm = spark._jvm
    path_type = jvm.org.apache.hadoop.fs.Path
    filesystem = jvm.org.apache.hadoop.fs.FileSystem.get(spark._jsc.hadoopConfiguration())
    staging_path = path_type(staging_root)
    current_path = path_type(current_root)
    archive_path = path_type(f"{archive_root}/{run_id}-previous")

    filesystem.mkdirs(path_type(archive_root))
    moved_previous = False
    if filesystem.exists(current_path):
        if not filesystem.rename(current_path, archive_path):
            raise RuntimeError("Could not archive the currently published warehouse.")
        moved_previous = True

    if not filesystem.rename(staging_path, current_path):
        if moved_previous:
            filesystem.rename(archive_path, current_path)
        raise RuntimeError("Could not atomically publish the staged warehouse.")

    archives = sorted(
        [status.getPath() for status in filesystem.listStatus(path_type(archive_root))],
        key=lambda item: item.getName(),
        reverse=True,
    )
    for old_path in archives[3:]:
        filesystem.delete(old_path, True)

    return source_counts, result_counts


def main():
    args = parse_args()
    run_id = f"{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:8]}"
    spark = (
        SparkSession.builder
        .appName(f"gray-analytics-{args.mode}-{run_id}")
        .config("spark.sql.session.timeZone", "Asia/Shanghai")
        .getOrCreate()
    )
    spark.sparkContext.setLogLevel("WARN")

    try:
        frames = load_demo(spark, args.input) if args.mode == "demo" else load_mysql(spark)
        for required in SOURCE_COLUMNS:
            if required not in frames:
                raise ValueError(f"Missing source dataset: {required}")
        marts = build_marts(spark, frames)
        source_counts, result_counts = publish(spark, frames, marts, args.mode, run_id)
        print(json.dumps({
            "status": "SUCCESS",
            "runId": run_id,
            "mode": args.mode,
            "sourceCounts": source_counts,
            "resultCounts": result_counts,
        }, ensure_ascii=False))
    except Exception as error:
        print(json.dumps({"status": "FAILED", "runId": run_id, "error": str(error)}, ensure_ascii=False), file=sys.stderr)
        raise
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
