# RC Truck 1:43 — Web Bluetooth Controller

Web controller statis berbasis **Web Bluetooth API** untuk mengendalikan RC Truck skala 1:43 (ESP32-C3 SuperMini + NimBLE).

## Menjalankan dengan Docker Compose

### 1. Lokal (Laptop/PC)
```bash
docker compose up -d
```
Buka di browser (Google Chrome / Vivaldi / Edge):
- **http://localhost:8008**

Untuk menghentikan:
```bash
docker compose down
```

### 2. Home Server (Online)
Jalankan perintah yang sama (`docker compose up -d`) di server, lalu arahkan **reverse proxy HTTPS** (Nginx Proxy Manager / Caddy / Traefik / Cloudflare Tunnel) ke `http://<host>:8008`.

> **Penting:** Web Bluetooth mewajibkan **HTTPS** saat diakses lewat domain/IP selain `localhost`.
> - **Android / Desktop:** Buka lewat **Google Chrome**.
> - **iOS (iPhone/iPad):** Buka lewat aplikasi **Bluefy – Web BLE Browser**.
