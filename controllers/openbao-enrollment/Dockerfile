FROM python:3.13-alpine@sha256:b47659d21a60135f52f162f9a9234784dcef99bdbaf6cd57c8486bfd0eddb29d

WORKDIR /app
RUN addgroup -S -g 65532 controller \
 && adduser -S -D -H -u 65532 -G controller controller
COPY --chown=65532:65532 src/ /app/src/
USER 65532:65532
ENV PYTHONPATH=/app/src PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
ENTRYPOINT ["python", "-m", "openbao_enrollment_controller"]
