import {
  IconGlobe,
  IconPlus,
  IconQr,
  IconShieldCheck,
  IconUser,
} from "./Icons.jsx";
import { NotificationCenter } from "./NotificationCenter.jsx";
import { ThemeControl } from "./ThemeControl.jsx";

export function AppHeader({
  t,
  demoMode,
  error,
  sseLive,
  notifications,
  currentUser,
  onToggleLanguage,
  onOpenTracker,
  onMarkAllRead,
  onSendTestNotification,
  onOpenAuth,
  onLogout,
  onOpenNewComplaint,
}) {
  return (
    <header className="app-header">
      <div className="brand-block">
        <div className="brand-icon">
          <IconShieldCheck size={24} />
        </div>
        <div>
          <h1 className="app-title">{t("appTitle")}</h1>
          <div className="app-subtitle-row">
            <p className="app-subtitle">{t("appSubtitle")}</p>
            <span
              className={`connection-pill ${
                demoMode
                  ? "connection-demo"
                  : error
                  ? "connection-offline"
                  : "connection-online"
              }`}
            >
              <span className="connection-dot" aria-hidden="true" />
              <span>
                {demoMode
                  ? "Demo Mode"
                  : error
                  ? "Offline"
                  : sseLive
                  ? "Live SSE + MongoDB"
                  : "MongoDB Connected"}
              </span>
            </span>
          </div>
        </div>
      </div>

      <div className="header-actions">
        <button
          type="button"
          className="btn btn-ghost btn-icon-label"
          onClick={onToggleLanguage}
          title="Switch English / Kannada"
        >
          <IconGlobe size={16} />
          <span>{t("languageLabel")}</span>
        </button>

        <button
          type="button"
          className="btn btn-secondary btn-icon-label"
          onClick={onOpenTracker}
        >
          <IconQr size={16} />
          <span>{t("trackTicket")}</span>
        </button>

        <NotificationCenter
          notifications={notifications}
          onMarkAllRead={onMarkAllRead}
          onSendTestNotification={onSendTestNotification}
        />

        <ThemeControl />

        {currentUser ? (
          <div className="user-pill-group">
            <button
              type="button"
              className="btn btn-secondary btn-icon-label"
              onClick={onOpenAuth}
              title="Switch role or view account"
            >
              <IconUser size={15} />
              <span>{currentUser.role}</span>
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onLogout}>
              {t("signOut")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-icon-label"
            onClick={onOpenAuth}
          >
            <IconUser size={15} />
            <span>{t("signIn")}</span>
          </button>
        )}

        <button type="button" className="btn btn-primary" onClick={onOpenNewComplaint}>
          <IconPlus size={18} />
          <span>{t("submitComplaint")}</span>
        </button>
      </div>
    </header>
  );
}
