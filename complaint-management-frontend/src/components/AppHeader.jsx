import { AccessibilityBar } from "./AccessibilityBar.jsx";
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
  lang,
  demoMode,
  error,
  sseLive,
  offlineCount = 0,
  notifications,
  currentUser,
  onChangeLanguage,
  onOpenTracker,
  onOpenSos,
  onSyncOffline,
  onVoiceCommand,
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
        <AccessibilityBar onVoiceCommand={onVoiceCommand} />

        <label className="lang-select-wrap" title="Switch language">
          <IconGlobe size={15} />
          <select
            aria-label="Interface language"
            className="inline-select"
            value={lang || "en"}
            onChange={(e) => onChangeLanguage(e.target.value)}
          >
            <option value="en">English</option>
            <option value="kn">ಕನ್ನಡ</option>
            <option value="hi">हिन्दी</option>
            <option value="ta">தமிழ்</option>
          </select>
        </label>

        {offlineCount > 0 && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onSyncOffline}
            title="Sync queued offline complaint drafts"
          >
            Sync Offline ({offlineCount})
          </button>
        )}

        <button
          type="button"
          className="btn btn-danger btn-sm"
          onClick={onOpenSos}
          title="Emergency Campus SOS Dispatch"
        >
          SOS Alert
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
