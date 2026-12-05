import { useId, useState } from "react";
import { IconBell } from "./Icons.jsx";

export function NotificationCenter({
  notifications,
  onMarkAllRead,
  onSendTestNotification,
}) {
  const popoverId = useId();
  const [channelFilter, setChannelFilter] = useState("All");

  const unreadCount = notifications.filter((n) => !n.read).length;
  const visible = notifications.filter(
    (n) => channelFilter === "All" || n.channel === channelFilter
  );

  const enableBrowserPush = async () => {
    if (!("Notification" in window)) return;
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      new Notification("Campus CMS Push Enabled", {
        body: "You will receive live alerts for complaint updates & SLA breaches.",
      });
    }
  };

  return (
    <div className="notif-wrapper">
      <button
        type="button"
        className="btn btn-ghost btn-icon-label notif-trigger-btn"
        popoverTarget={popoverId}
        aria-label={`Notifications (${unreadCount} unread)`}
      >
        <IconBell size={16} />
        {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
      </button>

      <div id={popoverId} popover="auto" className="notif-popover">
        <div className="notif-popover-header">
          <div>
            <strong>Notifications &amp; Dispatch Log</strong>
            <span className="cell-sub">Email · SMS · WhatsApp · Live SSE</span>
          </div>
          <div className="notif-header-actions">
            <button type="button" className="btn btn-xs btn-ghost" onClick={onMarkAllRead}>
              Mark read
            </button>
            <button type="button" className="btn btn-xs btn-secondary" onClick={enableBrowserPush}>
              Enable Push
            </button>
          </div>
        </div>

        <div className="notif-channel-tabs">
          {["All", "In-App", "Email", "SMS", "WhatsApp"].map((ch) => (
            <button
              key={ch}
              type="button"
              className={`btn btn-xs ${channelFilter === ch ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setChannelFilter(ch)}
            >
              {ch}
            </button>
          ))}
        </div>

        <div className="notif-list">
          {visible.length === 0 ? (
            <p className="cell-sub">No notifications in this channel yet.</p>
          ) : (
            visible.slice(0, 15).map((item, idx) => (
              <div key={item._id || idx} className={`notif-item ${item.read ? "" : "is-unread"}`}>
                <div className="notif-item-top">
                  <span className={`channel-tag channel-${(item.channel || "in-app").toLowerCase()}`}>
                    {item.channel}
                  </span>
                  <span className="cell-sub">{item.status}</span>
                </div>
                <strong className="notif-subject">{item.subject}</strong>
                <p className="notif-msg">{item.message}</p>
              </div>
            ))
          )}
        </div>

        <div className="notif-popover-footer">
          <button
            type="button"
            className="btn btn-xs btn-secondary"
            onClick={() => onSendTestNotification("WhatsApp")}
          >
            Test Multi-Channel Alert
          </button>
        </div>
      </div>
    </div>
  );
}
