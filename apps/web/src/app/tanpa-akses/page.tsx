export default function NoAccessPage() {
  return (
    <main className="narrow">
      <section className="card">
        <h1>Belum ada dashboard untuk akun Anda</h1>
        <p>
          Akun Odoo Anda belum punya peran yang membuka dashboard Insight (keuangan, penjualan, stok, pembelian atau
          SDM). Minta admin Odoo menambahkan hak akses yang sesuai, lalu buka lagi Insight dari Odoo.
        </p>
        <form method="post" action="/logout">
          <button type="submit">Keluar</button>
        </form>
      </section>
    </main>
  );
}
