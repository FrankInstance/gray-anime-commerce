ARG SPARK_VERSION=4.1.2
ARG HADOOP_VERSION=3.5.0
FROM apache/spark:${SPARK_VERSION}@sha256:e334db9626cb9c5a3e72928c2c2f0efc668769a0b605f116afe6ea7adb38f546 AS spark-dist
FROM apache/hadoop:${HADOOP_VERSION}@sha256:46980ea1653eb3453d9cf43c4b7cb69c4729e19612d4902da0372d11e11a7a12

ARG MYSQL_CONNECTOR_VERSION=9.7.0

USER root

COPY --from=spark-dist --chown=hadoop:users /opt/spark /opt/spark

RUN mkdir -p /opt/spark/conf /opt/spark/logs /var/lib/spark-metastore /opt/gray-analytics \
    && curl --fail --location --retry 10 --retry-all-errors --retry-delay 2 \
       --output "/opt/spark/jars/mysql-connector-j-${MYSQL_CONNECTOR_VERSION}.jar" \
       "https://repo1.maven.org/maven2/com/mysql/mysql-connector-j/${MYSQL_CONNECTOR_VERSION}/mysql-connector-j-${MYSQL_CONNECTOR_VERSION}.jar" \
    && chown -R hadoop:users /opt/spark /var/lib/spark-metastore /opt/gray-analytics

ENV HADOOP_HOME=/opt/hadoop
ENV HADOOP_CONF_DIR=/opt/hadoop/etc/hadoop
ENV YARN_CONF_DIR=/opt/hadoop/etc/hadoop
ENV SPARK_HOME=/opt/spark
ENV JAVA_HOME=/opt/java/openjdk
ENV PYSPARK_PYTHON=/usr/bin/python3
ENV PYSPARK_DRIVER_PYTHON=/usr/bin/python3
ENV PATH=/opt/spark/bin:/opt/spark/sbin:/opt/hadoop/bin:${PATH}

COPY --chown=hadoop:users deploy/analytics/hadoop/config/ /opt/hadoop/etc/hadoop/
COPY --chown=hadoop:users deploy/analytics/spark/config/ /opt/spark/conf/
COPY --chown=hadoop:users deploy/analytics/spark/entrypoint.sh /opt/gray-analytics/entrypoint.sh

RUN chmod 0755 /opt/gray-analytics/entrypoint.sh

USER hadoop
WORKDIR /opt/hadoop
ENTRYPOINT ["/usr/local/bin/dumb-init", "--", "/opt/gray-analytics/entrypoint.sh"]
