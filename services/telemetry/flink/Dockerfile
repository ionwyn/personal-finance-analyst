# Flink with the Kafka connector and the jobs in jobs.sql.
FROM flink:2.3.1-scala_2.12-java21
ADD --chown=flink:flink --chmod=644 --checksum=sha256:08630bfc4bf1e82cf8d65fbdb04a97967216fc44acd4215708f9a5256fd2928a \
  https://repo1.maven.org/maven2/org/apache/flink/flink-sql-connector-kafka/5.1.0-2.3/flink-sql-connector-kafka-5.1.0-2.3.jar \
  /opt/flink/lib/
# The gateway compresses messages with zstd, which the connector can't read by itself.
ADD --chown=flink:flink --chmod=644 --checksum=sha256:b6c3237e24b8252a5a9c3a0e1ae30ef8f323412e74bd358548b7a9e527d676df \
  https://repo1.maven.org/maven2/com/github/luben/zstd-jni/1.5.6-10/zstd-jni-1.5.6-10.jar \
  /opt/flink/lib/
# Progress lives here, on a volume that belongs to the flink user.
USER root
RUN mkdir -p /data/checkpoints /data/jobs && chown -R flink:flink /data
USER flink
COPY --chmod=755 start.sh submit.sh /opt/telemetry/
COPY jobs.sql /opt/telemetry/
CMD ["/opt/telemetry/start.sh"]
