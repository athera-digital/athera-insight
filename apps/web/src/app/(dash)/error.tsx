"use client";

export default function DashError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="card">
      <h2>Data gagal dimuat</h2>
      <p className="muted">Coba lagi sebentar. Jika berulang, kirim kode ini ke Athera: {error.digest ?? "-"}</p>
      <button type="button" onClick={reset}>
        Coba lagi
      </button>
    </section>
  );
}
