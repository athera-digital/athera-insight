export default function LoginPage() {
  return (
    <main className="narrow">
      <section className="card">
        {/* eslint-disable-next-line @next/next/no-img-element -- static WebP already sized */}
        <img src="/brand/athera-mark-192.webp" alt="" width={192} height={116} className="login-mark" />
        <h1>
          Masuk ke <span className="text-brand">ATHERA</span> Insight
        </h1>
        <p>Buka Insight dari menu Insight di Odoo Anda. Anda akan masuk otomatis dengan akun Odoo.</p>
        <p className="muted">Jika sesi berakhir atau tautan sudah kedaluwarsa, buka lagi dari Odoo.</p>
      </section>
    </main>
  );
}
