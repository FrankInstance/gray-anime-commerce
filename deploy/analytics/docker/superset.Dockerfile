ARG SUPERSET_VERSION=6.0.0
FROM apache/superset:${SUPERSET_VERSION}

USER root
RUN /usr/local/bin/uv pip install --python /app/.venv/bin/python --no-cache \
      "PyHive==0.7.0" \
      "pure-sasl==0.6.2" \
      "thrift-sasl==0.4.3" \
      "psycopg2-binary==2.9.10"

COPY deploy/analytics/superset/entrypoint.sh /opt/gray-analytics/entrypoint.sh
COPY deploy/analytics/superset/superset_config.py /app/pythonpath/superset_config.py
RUN chmod 0755 /opt/gray-analytics/entrypoint.sh \
    && chown -R superset:superset /opt/gray-analytics /app/pythonpath

USER superset
ENTRYPOINT ["/opt/gray-analytics/entrypoint.sh"]
