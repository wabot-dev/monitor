import { MONITOR_CSS, LOGIN_CSS } from './styles'

export function LoginPage({ error }: { error: boolean }) {
  return (
    <div class="login-shell">
      <link rel="stylesheet" href="https://design.wabot.dev/assets/colors_and_type.css" />
      <style dangerouslySetInnerHTML={{ __html: MONITOR_CSS + LOGIN_CSS }} />
      <form class="login-form" method="post" action="/monitor/_action/login">
        <div class="login-head">
          <h2>Wabot Monitor</h2>
          <p class="login-sub">Inicia sesión para continuar</p>
        </div>
        {error ? (
          <p class="text-error">
            <strong>Error:</strong> usuario o contraseña incorrectos.
          </p>
        ) : null}
        <label class="login-field">
          Usuario
          <input name="username" autocomplete="username" />
        </label>
        <label class="login-field">
          Contraseña
          <input type="password" name="password" autocomplete="current-password" />
        </label>
        <button class="btn" type="submit">
          Iniciar sesión
        </button>
      </form>
    </div>
  )
}
