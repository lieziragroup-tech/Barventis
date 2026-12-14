# Barventis · Patch backup lintas cabang

Baseline ecc95ddd72259cacc3103fbdfad376043a5b6efe. Kandidat 2ea2f1ec9b92b3599ac1577cd0091fb65becea07.

Timpa file source dan tes di atas baseline staging, lalu deploy frontend. SQL bucket privat yang sudah dipasang pada putaran sebelumnya tetap dipakai.

Sesudah deploy, buat satu backup baru sebagai Owner saat BSD aktif. Unduh ulang dari riwayat backup. Bandingkan ID material dan ID biaya lokasi Gudang Central QA dengan ekspor SQL privat. Baca laporan retest untuk kondisi rilis dan bukti saat ini.
