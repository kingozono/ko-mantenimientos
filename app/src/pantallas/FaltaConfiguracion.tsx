export function FaltaConfiguracion({ motivo }: { motivo: string }) {
  return (
    <main className="centrado">
      <section className="tarjeta">
        <h1>La app no está configurada</h1>
        <p>{motivo}</p>
      </section>
    </main>
  )
}
