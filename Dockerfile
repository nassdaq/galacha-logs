# Stage 1: Build
FROM rust:1.83-bookworm AS builder

WORKDIR /app

# Cache dependencies
COPY Cargo.toml Cargo.lock ./
COPY crates/api/Cargo.toml crates/api/
RUN mkdir -p crates/api/src && echo "fn main() {}" > crates/api/src/main.rs
RUN cargo build --release -p galacha-api && rm -rf crates/api/src

# Build actual source
COPY crates/ crates/
RUN touch crates/api/src/main.rs && cargo build --release -p galacha-api

# Stage 2: Runtime
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/galacha-logs

COPY --from=builder /app/target/release/galacha-api .
COPY migrations/ migrations/
COPY GeoLite2-City.mmdb .

EXPOSE 3001

CMD ["./galacha-api"]
