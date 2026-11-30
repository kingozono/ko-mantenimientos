import { Route, Routes } from 'react-router-dom'
import { Marco } from './componentes/Marco'
import { Inicio } from './pantallas/Inicio'
import { NoEncontrada } from './pantallas/NoEncontrada'
import { FaltaConfiguracion } from './pantallas/FaltaConfiguracion'
import type { Config } from './lib/config'

export function App({ config }: { config: Config }) {
  if (!config.ok) return <FaltaConfiguracion motivo={config.motivo} />
  return (
    <Routes>
      <Route element={<Marco />}>
        <Route index element={<Inicio />} />
        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  )
}
