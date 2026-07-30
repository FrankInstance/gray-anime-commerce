#!/usr/bin/env python3
import json
import os
from uuid import uuid4

from flask import g
from superset import db, security_manager
from superset.app import create_app


DATABASE_NAME = "Gray Analytics"
DATABASE_URI = "hive://hive@analytics-spark-thrift:10000/gray_analytics"
DASHBOARD_SLUG = "gray-local-analytics"

DATASETS = {
    "analytics_run": {
        "columns": [
            ("run_id", "STRING", False),
                ("data_mode", "STRING", False),
                ("generated_at", "TIMESTAMP", True),
                ("source_counts_json", "STRING", False),
                ("result_counts_json", "STRING", False),
                ("schema_json", "STRING", False),
            ],
        "metrics": {},
    },
    "dm_daily_business": {
        "columns": [
            ("metric_date", "DATE", True),
            ("order_count", "BIGINT", False),
            ("paid_order_count", "BIGINT", False),
            ("revenue_cents", "BIGINT", False),
            ("avg_paid_order_cents", "DOUBLE", False),
            ("payment_success_rate", "DOUBLE", False),
            ("active_reader_count", "BIGINT", False),
            ("avg_reading_progress", "DOUBLE", False),
            ],
            "metrics": {
                "count": ("记录数", "COUNT(*)"),
                "sum__order_count": ("订单数", "SUM(order_count)"),
                "sum__paid_order_count": ("已支付订单", "SUM(paid_order_count)"),
                "sum__revenue_cents": ("营业额（元）", "SUM(revenue_cents) / 100.0"),
            "avg__payment_success_rate": ("支付成功率", "AVG(payment_success_rate)"),
            "sum__active_reader_count": ("阅读用户数", "SUM(active_reader_count)"),
            "avg__reading_progress": ("平均阅读进度", "AVG(avg_reading_progress)"),
        },
    },
    "dm_order_distribution": {
        "columns": [
            ("metric_date", "DATE", True),
            ("order_type", "STRING", False),
            ("order_status", "STRING", False),
            ("order_count", "BIGINT", False),
            ("revenue_cents", "BIGINT", False),
        ],
            "metrics": {
                "sum__order_count": ("订单数", "SUM(order_count)"),
                "sum__revenue_cents": ("营业额（元）", "SUM(revenue_cents) / 100.0"),
        },
    },
    "dm_product_performance": {
        "columns": [
            ("product_id", "BIGINT", False),
            ("product_title", "STRING", False),
            ("product_type", "STRING", False),
            ("paid_order_count", "BIGINT", False),
            ("units_sold", "BIGINT", False),
            ("revenue_cents", "BIGINT", False),
        ],
        "metrics": {
                "sum__paid_order_count": ("已支付订单", "SUM(paid_order_count)"),
                "sum__units_sold": ("销量", "SUM(units_sold)"),
                "sum__revenue_cents": ("营业额（元）", "SUM(revenue_cents) / 100.0"),
        },
    },
    "dm_payment_quality": {
        "columns": [
            ("metric_date", "DATE", True),
            ("channel", "STRING", False),
            ("payment_status", "STRING", False),
            ("failure_code", "STRING", False),
            ("payment_count", "BIGINT", False),
            ("amount_cents", "BIGINT", False),
        ],
        "metrics": {
            "sum__payment_count": ("支付笔数", "SUM(payment_count)"),
            "sum__amount_cents": ("支付金额（分）", "SUM(amount_cents)"),
        },
    },
    "dm_content_engagement": {
        "columns": [
            ("work_id", "BIGINT", False),
            ("work_title", "STRING", False),
            ("work_type", "STRING", False),
            ("category", "STRING", False),
            ("reader_count", "BIGINT", False),
            ("avg_progress_percent", "DOUBLE", False),
            ("completed_reader_count", "BIGINT", False),
        ],
        "metrics": {
            "sum__reader_count": ("阅读人数", "SUM(reader_count)"),
            "avg__progress_percent": ("平均阅读进度", "AVG(avg_progress_percent)"),
            "sum__completed_reader_count": ("完成阅读人数", "SUM(completed_reader_count)"),
        },
    },
    "dm_points_flow": {
        "columns": [
            ("metric_date", "DATE", True),
            ("reason", "STRING", False),
            ("direction", "STRING", False),
            ("entry_count", "BIGINT", False),
            ("points_amount", "BIGINT", False),
        ],
        "metrics": {
            "sum__entry_count": ("记录数", "SUM(entry_count)"),
            "sum__points_amount": ("积分", "SUM(points_amount)"),
        },
    },
}


def chart_params(dataset, viz_type, **values):
    base = {
        "datasource": f"{dataset.id}__table",
        "viz_type": viz_type,
        "adhoc_filters": [],
        "time_range": "No filter",
        "row_limit": 10000,
    }
    base.update(values)
    return json.dumps(base, ensure_ascii=False, separators=(",", ":"))


def ensure_database():
    database = db.session.query(Database).filter(Database.database_name == DATABASE_NAME).one_or_none()
    if database is None:
        database = Database(database_name=DATABASE_NAME, sqlalchemy_uri=DATABASE_URI)
        db.session.add(database)
    else:
        database.sqlalchemy_uri = DATABASE_URI
    database.expose_in_sqllab = True
    database.allow_ctas = False
    database.allow_cvas = False
    database.allow_dml = False
    db.session.commit()
    return database


def ensure_dataset(database, table_name, definition):
    dataset = (
        db.session.query(SqlaTable)
        .filter(SqlaTable.database_id == database.id)
        .filter(SqlaTable.schema == "gray_analytics")
        .filter(SqlaTable.table_name == table_name)
        .one_or_none()
    )
    if dataset is None:
        dataset = SqlaTable(
            database=database,
            schema="gray_analytics",
            table_name=table_name,
            main_dttm_col=None,
        )
        db.session.add(dataset)
        db.session.flush()

    existing_columns = {column.column_name: column for column in dataset.columns}
    for column_name, column_type, is_dttm in definition["columns"]:
        column = existing_columns.get(column_name)
        if column is None:
            column = TableColumn(column_name=column_name, type=column_type, table=dataset)
            dataset.columns.append(column)
        column.type = column_type
        column.is_dttm = is_dttm
        column.filterable = True
        column.groupby = not is_dttm
        if is_dttm and dataset.main_dttm_col is None:
            dataset.main_dttm_col = column_name

    existing_metrics = {metric.metric_name: metric for metric in dataset.metrics}
    for metric_name, (verbose_name, expression) in definition["metrics"].items():
        metric = existing_metrics.get(metric_name)
        if metric is None:
            metric = SqlMetric(metric_name=metric_name, expression=expression, table=dataset)
            dataset.metrics.append(metric)
        metric.verbose_name = verbose_name
        metric.expression = expression
    db.session.commit()
    return dataset


def ensure_chart(name, dataset, viz_type, params):
    chart = (
        db.session.query(Slice)
        .filter(Slice.slice_name == name)
        .filter(Slice.datasource_id == dataset.id)
        .filter(Slice.datasource_type == "table")
        .one_or_none()
    )
    if chart is None:
        chart = Slice(
            slice_name=name,
            datasource_id=dataset.id,
            datasource_type="table",
            viz_type=viz_type,
            params=params,
        )
        db.session.add(chart)
    chart.viz_type = viz_type
    chart.params = params
    db.session.commit()
    return chart


def build_charts(datasets):
    daily = datasets["dm_daily_business"]
    order_dist = datasets["dm_order_distribution"]
    products = datasets["dm_product_performance"]
    payments = datasets["dm_payment_quality"]
    content = datasets["dm_content_engagement"]
    points = datasets["dm_points_flow"]
    run = datasets["analytics_run"]

    charts = [
        ensure_chart("订单数", daily, "big_number_total",
                     chart_params(daily, "big_number_total", metric="sum__order_count", subheader="")),
        ensure_chart("已支付订单", daily, "big_number_total",
                     chart_params(daily, "big_number_total", metric="sum__paid_order_count", subheader="")),
            ensure_chart("营业额", daily, "big_number_total",
                         chart_params(daily, "big_number_total", metric="sum__revenue_cents",
                                      y_axis_format=",.2f", currency_format={"symbol": "CNY", "symbolPosition": "prefix"})),
        ensure_chart("支付成功率", daily, "big_number_total",
                     chart_params(daily, "big_number_total", metric="avg__payment_success_rate",
                                  y_axis_format=".1%")),
        ensure_chart("阅读用户数", daily, "big_number_total",
                     chart_params(daily, "big_number_total", metric="sum__active_reader_count")),
        ensure_chart("平均阅读进度", daily, "big_number_total",
                     chart_params(daily, "big_number_total", metric="avg__reading_progress",
                                  y_axis_format=".1f")),
        ensure_chart("每日订单与营业额", daily, "echarts_timeseries_line",
                     chart_params(daily, "echarts_timeseries_line", x_axis="metric_date",
                                  metrics=["sum__order_count", "sum__revenue_cents"], groupby=[],
                                  show_legend=True, rich_tooltip=True, tooltipTimeFormat="smart_date")),
        ensure_chart("订单类型和状态分布", order_dist, "pie",
                     chart_params(order_dist, "pie", groupby=["order_type", "order_status"],
                                  metric="sum__order_count",
                                  sort_by_metric=True, show_legend=True, label_type="key_value")),
        ensure_chart("商品销量与营业额排行", products, "echarts_timeseries_bar",
                     chart_params(products, "echarts_timeseries_bar", x_axis="product_title",
                                  metrics=["sum__units_sold", "sum__revenue_cents"], groupby=[],
                                  x_axis_sort="sum__revenue_cents", x_axis_sort_asc=False,
                                  show_legend=True, truncate_metric=True)),
        ensure_chart("支付渠道及失败原因", payments, "table",
                     chart_params(payments, "table",
                                  all_columns=["channel", "payment_status", "failure_code", "payment_count", "amount_cents"],
                                  order_by_cols=[json.dumps(["payment_count", False])],
                                  include_search=True, table_filter=True)),
        ensure_chart("作品与分类阅读完成度", content, "echarts_timeseries_bar",
                     chart_params(content, "echarts_timeseries_bar", x_axis="work_title",
                                  metrics=["sum__reader_count", "sum__completed_reader_count"], groupby=["category"],
                                  x_axis_sort="sum__reader_count", x_axis_sort_asc=False, show_legend=True)),
        ensure_chart("积分获取和使用情况", points, "echarts_timeseries_line",
                     chart_params(points, "echarts_timeseries_line", x_axis="metric_date",
                                  metrics=["sum__points_amount"], groupby=["direction"],
                                  show_legend=True, rich_tooltip=True)),
        ensure_chart("当前数据", run, "table",
                     chart_params(run, "table",
                                  all_columns=["data_mode", "run_id", "generated_at"],
                                  order_by_cols=[json.dumps(["generated_at", False])])),
    ]
    return charts


def dashboard_position(charts):
    position = {
        "DASHBOARD_VERSION_KEY": "v2",
        "ROOT_ID": {"id": "ROOT_ID", "type": "ROOT", "children": ["GRID_ID"]},
        "GRID_ID": {"id": "GRID_ID", "type": "GRID", "parents": ["ROOT_ID"], "children": []},
    }
    rows = [
        charts[12:13],
        charts[0:3],
        charts[3:6],
        charts[6:8],
        charts[8:10],
        charts[10:12],
    ]
    for row_index, row_charts in enumerate(rows, start=1):
        row_id = f"ROW-{row_index}"
        position["GRID_ID"]["children"].append(row_id)
        position[row_id] = {
            "id": row_id,
            "type": "ROW",
            "parents": ["ROOT_ID", "GRID_ID"],
            "children": [],
            "meta": {"background": "BACKGROUND_TRANSPARENT"},
        }
        width = max(3, 12 // len(row_charts))
        for chart in row_charts:
            chart_id = f"CHART-{chart.id}"
            position[row_id]["children"].append(chart_id)
            position[chart_id] = {
                "id": chart_id,
                "type": "CHART",
                "parents": ["ROOT_ID", "GRID_ID", row_id],
                "children": [],
                "meta": {
                    "chartId": chart.id,
                    "height": 20 if chart.viz_type != "big_number_total" else 12,
                    "width": width,
                    "uuid": str(chart.uuid),
                },
            }
    return position


def native_filters(datasets):
    daily = datasets["dm_daily_business"]
    orders = datasets["dm_order_distribution"]
    content = datasets["dm_content_engagement"]
    common = {
        "controlValues": {"enableEmptyFilter": False},
        "cascadeParentIds": [],
        "scope": {"rootPath": ["ROOT_ID"], "excluded": []},
        "chartsInScope": [],
        "tabsInScope": [],
        "type": "NATIVE_FILTER",
        "description": "",
    }
    return [
        {
            **common,
            "id": f"NATIVE_FILTER-{uuid4()}",
            "name": "日期",
            "filterType": "filter_time",
            "targets": [{"datasetId": daily.id, "column": {"name": "metric_date"}}],
            "defaultDataMask": {"extraFormData": {}, "filterState": {"value": "No filter"}},
        },
        {
            **common,
            "id": f"NATIVE_FILTER-{uuid4()}",
            "name": "订单类型",
            "filterType": "filter_select",
            "targets": [{"datasetId": orders.id, "column": {"name": "order_type"}}],
            "defaultDataMask": {"extraFormData": {}, "filterState": {"value": None}},
        },
        {
            **common,
            "id": f"NATIVE_FILTER-{uuid4()}",
            "name": "作品分类",
            "filterType": "filter_select",
            "targets": [{"datasetId": content.id, "column": {"name": "category"}}],
            "defaultDataMask": {"extraFormData": {}, "filterState": {"value": None}},
        },
    ]


def ensure_dashboard(charts, datasets):
    dashboard = db.session.query(Dashboard).filter(Dashboard.slug == DASHBOARD_SLUG).one_or_none()
    if dashboard is None:
        dashboard = Dashboard(dashboard_title="Gray 本地数据分析", slug=DASHBOARD_SLUG)
        db.session.add(dashboard)
    dashboard.dashboard_title = "Gray 本地数据分析"
    dashboard.published = True
    dashboard.position_json = json.dumps(dashboard_position(charts), ensure_ascii=False, separators=(",", ":"))
    dashboard.json_metadata = json.dumps({
        "color_scheme": "supersetColors",
        "refresh_frequency": 0,
        "timed_refresh_immune_slices": [],
        "expanded_slices": {},
        "native_filter_configuration": native_filters(datasets),
    }, ensure_ascii=False, separators=(",", ":"))
    dashboard.slices = charts
    db.session.commit()
    return dashboard


def main():
    app = create_app()
    with app.app_context():
        global SqlaTable, SqlMetric, TableColumn, Database, Dashboard, Slice
        from superset.connectors.sqla.models import SqlaTable, SqlMetric, TableColumn
        from superset.models.core import Database
        from superset.models.dashboard import Dashboard
        from superset.models.slice import Slice

        g.user = security_manager.find_user(username=os.environ["SUPERSET_ADMIN_USERNAME"])
        database = ensure_database()
        datasets = {
            table_name: ensure_dataset(database, table_name, definition)
            for table_name, definition in DATASETS.items()
        }
        charts = build_charts(datasets)
        dashboard = ensure_dashboard(charts, datasets)
        print(f"Superset dashboard is ready: /superset/dashboard/{dashboard.slug}/")


if __name__ == "__main__":
    main()
