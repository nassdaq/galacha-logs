use maxminddb::{geoip2, Mmap, Reader};
use serde::Serialize;
use std::net::IpAddr;
use std::path::Path;

/// Memory-mapped GeoIP lookup using MaxMind GeoLite2-City database.
/// Uses mmap instead of loading the entire ~60MB file into RAM — the OS
/// pages in only the portions actually accessed during lookups.
pub struct GeoIpLookup {
    reader: Option<Reader<Mmap>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GeoLocation {
    pub city: Option<String>,
    pub country: Option<String>,
    pub country_code: Option<String>,
    pub region: Option<String>,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
}

impl GeoIpLookup {
    /// Memory-map the GeoLite2-City.mmdb database from the given path.
    /// Returns a GeoIpLookup with None reader if file doesn't exist (graceful degradation).
    pub fn new(path: &str) -> Self {
        if !Path::new(path).exists() {
            tracing::warn!(
                "GeoIP database not found at '{}'. Location tracking disabled. \
                 Download GeoLite2-City.mmdb from https://dev.maxmind.com/geoip/geolite2-free-geolocation-data",
                path
            );
            return Self { reader: None };
        }

        match Reader::open_mmap(path) {
            Ok(reader) => {
                tracing::info!("GeoIP database memory-mapped from '{}' (zero-copy, OS-paged)", path);
                Self {
                    reader: Some(reader),
                }
            }
            Err(e) => {
                tracing::error!("Failed to load GeoIP database '{}': {}", path, e);
                Self { reader: None }
            }
        }
    }

    /// Look up location info for an IP address string.
    pub fn lookup(&self, ip_str: &str) -> Option<GeoLocation> {
        let reader = self.reader.as_ref()?;
        let ip: IpAddr = ip_str.parse().ok()?;

        let city: geoip2::City = reader.lookup(ip).ok()?;

        let city_name = city
            .city
            .as_ref()
            .and_then(|c| c.names.as_ref())
            .and_then(|n| n.get("en"))
            .map(|s| s.to_string());

        let country_name = city
            .country
            .as_ref()
            .and_then(|c| c.names.as_ref())
            .and_then(|n| n.get("en"))
            .map(|s| s.to_string());

        let country_code = city
            .country
            .as_ref()
            .and_then(|c| c.iso_code)
            .map(|s| s.to_string());

        let region = city
            .subdivisions
            .as_ref()
            .and_then(|s| s.first())
            .and_then(|s| s.names.as_ref())
            .and_then(|n| n.get("en"))
            .map(|s| s.to_string());

        let (latitude, longitude) = city
            .location
            .as_ref()
            .map(|l| (l.latitude, l.longitude))
            .unwrap_or((None, None));

        Some(GeoLocation {
            city: city_name,
            country: country_name,
            country_code,
            region,
            latitude,
            longitude,
        })
    }
}
