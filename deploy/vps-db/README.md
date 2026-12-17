# Deploy PostgreSQL 16 + PgBouncer (TLS) di VPS

Konfigurasi ini menjalankan PostgreSQL 16 dan PgBouncer dengan TLS untuk arsitektur aplikasi di Vercel dan database di VPS.

- PostgreSQL hanya listen di `127.0.0.1:5432` (tidak diekspos ke internet).
- PgBouncer listen di port `${PGBOUNCER_PORT:-6432}` dan menjadi satu-satunya pintu masuk dari aplikasi.
- Koneksi dari internet ke PgBouncer wajib TLS (`CLIENT_TLS_SSLMODE=require`).

> Jangan commit file `.env`, isi folder `certs/`, maupun `backups/` ke repository.

## 1. Siapkan konfigurasi

Salin contoh environment lalu isi password yang kuat:

```bash
cd deploy/vps-db
cp .env.example .env
# Edit .env: ganti POSTGRES_PASSWORD dengan password acak yang kuat
```

Contoh membuat password acak:

```bash
openssl rand -base64 32
```

Sesuaikan firewall VPS agar port PgBouncer (`6432` atau sesuai `PGBOUNCER_PORT`) dapat diakses oleh aplikasi Vercel, dan jangan membuka port `5432` ke publik.

## 2. Buat sertifikat TLS self-signed

PgBouncer membutuhkan `certs/server.key` dan `certs/server.crt`.

```bash
cd deploy/vps-db
mkdir -p certs

openssl req -x509 -newkey rsa:2048 -sha256 -days 365 \
  -nodes \
  -keyout certs/server.key \
  -out certs/server.crt \
  -subj "/CN=pgbouncer" \
  -addext "subjectAltName=DNS:pgbouncer,IP:127.0.0.1"

chmod 644 certs/server.key certs/server.crt
```

Sertifikat self-signed dapat dipakai karena koneksi menggunakan `sslmode=require` (enkripsi tanpa verifikasi CA). Pastikan `server.key` dapat dibaca oleh user di dalam container PgBouncer.

## 3. Jalankan service

```bash
cd deploy/vps-db
docker compose up -d
```

Cek status container dan log:

```bash
docker compose ps
docker compose logs -f postgres
docker compose logs -f pgbouncer
```

## 4. Konfigurasi aplikasi di Vercel

Gunakan PgBouncer sebagai host database dengan mode transaksi. Format `DATABASE_URL`:

```text
postgresql://<POSTGRES_USER>:<POSTGRES_PASSWORD>@<VPS_HOST_OR_IP>:<PGBOUNCER_PORT>/<POSTGRES_DB>?uselibpqcompat=true&sslmode=require
```

Contoh dengan nilai placeholder:

```text
postgresql://cibom:<POSTGRES_PASSWORD>@<VPS_IP>:6432/cibom?uselibpqcompat=true&sslmode=require
```

Catatan:

- URL-encode karakter khusus pada password (misalnya `@`, `:`, `/`, `#`, `%`) sebelum dimasukkan ke URL.
- Karena memakai PgBouncer transaction pooling, batasi connection pool di aplikasi. Set environment variable berikut di Vercel:

```text
DB_POOL_MAX=5
```

- `uselibpqcompat=true&sslmode=require` diperlukan agar driver `pg` memperlakukan `sslmode=require` secara kompatibel dengan libpq saat terhubung ke PgBouncer TLS.

## 5. Backup manual

Script `backup.sh` membaca `.env`, menjalankan `pg_dump --format=custom` di dalam container `cibom-postgres`, menyimpan hasil ke `backups/cibom_YYYYMMDD_HHMMSS.dump`, dan menghapus file `.dump` yang lebih tua dari 14 hari.

```bash
chmod +x deploy/vps-db/backup.sh
./deploy/vps-db/backup.sh
```

Atau dump manual ke stdout/file:

```bash
cd deploy/vps-db
set -a && source .env && set +a

docker exec cibom-postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  --format=custom --no-owner --no-acl \
  > "backups/cibom_$(date +%Y%m%d_%H%M%S).dump"
```

## 6. Restore backup

Pastikan container PostgreSQL berjalan. Restore ke database yang sama:

```bash
cd deploy/vps-db
set -a && source .env && set +a

docker exec -i cibom-postgres \
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  --clean --if-exists --no-owner --no-acl \
  < backups/cibom_YYYYMMDD_HHMMSS.dump
```

Jika ingin restore ke database baru, buat database terlebih dahulu lalu jalankan `pg_restore` tanpa `--clean`:

```bash
docker exec cibom-postgres createdb -U "$POSTGRES_USER" cibom_restore

docker exec -i cibom-postgres \
  pg_restore -U "$POSTGRES_USER" -d cibom_restore \
  --no-owner --no-acl \
  < backups/cibom_YYYYMMDD_HHMMSS.dump
```

## 7. Cron backup harian

Edit crontab user yang memiliki akses ke Docker (`crontab -e`), lalu tambahkan jadwal harian (contoh setiap hari pukul 02.00):

```cron
0 2 * * * /path/absolut/ke/deploy/vps-db/backup.sh >> /var/log/cibom-backup.log 2>&1
```

Ganti `/path/absolut/ke/deploy/vps-db/backup.sh` dengan path absolut script di VPS. Pastikan script executable (`chmod +x backup.sh`) dan user cron dapat menjalankan `docker exec`.
