CREATE DATABASE IF NOT EXISTS gray_analytics LOCATION 'hdfs:///gray/warehouse/tables';
USE gray_analytics;

CREATE TABLE IF NOT EXISTS ods_app_user
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/app_user';
CREATE TABLE IF NOT EXISTS ods_work
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/work';
CREATE TABLE IF NOT EXISTS ods_product
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/product';
CREATE TABLE IF NOT EXISTS ods_sku
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/sku';
CREATE TABLE IF NOT EXISTS ods_orders
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/orders';
CREATE TABLE IF NOT EXISTS ods_order_item
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/order_item';
CREATE TABLE IF NOT EXISTS ods_payment
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/payment';
CREATE TABLE IF NOT EXISTS ods_points_ledger
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/points_ledger';
CREATE TABLE IF NOT EXISTS ods_reading_progress
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/ods/reading_progress';

CREATE TABLE IF NOT EXISTS dm_daily_business
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/dm/dm_daily_business';
CREATE TABLE IF NOT EXISTS dm_order_distribution
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/dm/dm_order_distribution';
CREATE TABLE IF NOT EXISTS dm_product_performance
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/dm/dm_product_performance';
CREATE TABLE IF NOT EXISTS dm_payment_quality
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/dm/dm_payment_quality';
CREATE TABLE IF NOT EXISTS dm_content_engagement
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/dm/dm_content_engagement';
CREATE TABLE IF NOT EXISTS dm_points_flow
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/dm/dm_points_flow';
DROP TABLE IF EXISTS analytics_run;
CREATE TABLE analytics_run
USING PARQUET LOCATION 'hdfs:///gray/warehouse/current/meta/analytics_run';

REFRESH TABLE ods_app_user;
REFRESH TABLE ods_work;
REFRESH TABLE ods_product;
REFRESH TABLE ods_sku;
REFRESH TABLE ods_orders;
REFRESH TABLE ods_order_item;
REFRESH TABLE ods_payment;
REFRESH TABLE ods_points_ledger;
REFRESH TABLE ods_reading_progress;
REFRESH TABLE dm_daily_business;
REFRESH TABLE dm_order_distribution;
REFRESH TABLE dm_product_performance;
REFRESH TABLE dm_payment_quality;
REFRESH TABLE dm_content_engagement;
REFRESH TABLE dm_points_flow;
REFRESH TABLE analytics_run;
