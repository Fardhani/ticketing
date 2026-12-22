# Ticketing di GitHub

Aplikasi ticketing tanpa server: tampilan di **GitHub Pages**, database berupa file JSON di **repository GitHub**.

```
Browser --> GitHub Pages (repo "ticketing", kode aplikasi)
   |
   +------> GitHub API --> repo "ticketing-data" (private)
                           tickets/TCK-0001.json
                           tickets/TCK-0002.json
```

## Instalasi

### 1. Repo data (database)
1. Buat repository baru bernama `ticketing-data`, pilih **Private**.
2. Centang **Add a README file** (repo tidak boleh benar-benar kosong).

### 2. Repo aplikasi
1. Buat repository `ticketing`, pilih **Public** (GitHub Pages di akun Free hanya untuk repo publik).
2. Klik **uploading an existing file**, lalu drag semua isi folder ini (bukan file zip-nya) dan **Commit**.
3. Buka **Settings > Pages**. Source: **Deploy from a branch**, Branch: `main`, folder `/ (root)`, **Save**.
4. Tunggu beberapa menit, lalu buka `https://USERNAME.github.io/ticketing/`.

### 3. Token
1. Foto profil > **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
2. **Resource owner**: pemilik repo `ticketing-data`.
3. **Repository access**: Only select repositories > `ticketing-data`.
4. **Permissions**: Contents = **Read and write**.
5. Isi masa berlaku, generate, salin token.

### 4. Masuk
Buka aplikasi, isi pemilik repo, nama repo data, dan token.

## Dipakai tim
- Token fine-grained **tidak bisa** mengakses repo milik akun pribadi orang lain, walaupun Anda collaborator.
  Untuk tim, buat **Organization** (gratis), taruh `ticketing-data` di sana, lalu tambahkan anggota dengan akses Write.
- Setiap orang memakai token miliknya sendiri. Jangan berbagi token.
- Semua orang yang punya akses Write bisa mengubah semua tiket. Tidak ada peran admin/user di aplikasi.

## Keamanan
- Jangan pernah commit token ke repo mana pun.
- Token disimpan di browser. Pilih "Ingat di perangkat ini" hanya di perangkat pribadi.
- Semua GitHub Pages di bawah `USERNAME.github.io` berbagi penyimpanan browser yang sama.
  Jangan hosting halaman yang tidak Anda percaya di akun yang sama.

## Database
- Satu tiket = satu file JSON. Riwayat perubahan ada di tab **Commits** repo data.
- Backup: **Code > Download ZIP** pada repo data.
- Batas: daftar folder GitHub API maksimal 1.000 file. Di atas itu, perlu pengembangan lanjutan (mis. arsip).

## Screenshot, progress, due date
- Gambar PNG/JPG/GIF/WebP, maksimal 5 MB per file, disimpan di `attachments/<ID>/` pada repo data.
- Tiket disebut terlambat jika due date sudah lewat dan status bukan Resolved/Closed.
- Menghapus lampiran dilakukan manual di repo data. File tetap ada di riwayat Git, jadi sensor data sensitif sebelum diunggah.

## Kustomisasi
Edit `config.js` untuk kategori, prioritas, status, dan prefix ID.
