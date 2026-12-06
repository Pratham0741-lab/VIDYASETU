// GENERATED from frontend/shared/src by frontend/shared/sync.mjs. Do not edit here.
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { VsIcon, type VsIconName } from "./icons";
import { LogoMark } from "./Logo";
import { useSharedText, type SharedLang } from "./text";

/** Indian academic year (April to March) containing a date, e.g. "2026-27". */
export function academicYearOf(d: Date = new Date()): string {
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** A link that may point to the other portal (absolute URL) or inside this one. */
export function SmartLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  if (/^https?:\/\//.test(to)) {
    return (
      <a href={to} className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link to={to} className={className}>
      {children}
    </Link>
  );
}

export interface SiteLinks {
  home: string;
  help: string;
  faqs: string;
  grievance: string;
  accessibility: string;
  about: string;
  helpdesk: string;
  privacy: string;
  terms: string;
}

/* -------------------------------------------------------------- top strip */

export function TopStrip({ lang, onLanguage, links }: { lang: SharedLang; onLanguage: (l: SharedLang) => void; links: SiteLinks }) {
  const { st } = useSharedText();
  return (
    <section className="vs-topstrip" aria-label={st("brand.strip")}>
      <div className="vs-container vs-topstrip-inner">
        <a className="vs-skip" href="#vs-main">
          {st("strip.skip")}
        </a>
        <p className="vs-topstrip-title">{st("brand.strip")}</p>
        <div className="vs-topstrip-tools">
          <SmartLink to={links.accessibility} className="vs-topstrip-link">
            {st("strip.accessibility")}
          </SmartLink>
          <div className="vs-lang" role="group" aria-label={st("strip.language")}>
            {(["en", "hi"] as const).map((l) => (
              <button
                key={l}
                type="button"
                lang={l}
                aria-pressed={lang === l}
                className={lang === l ? "is-active" : ""}
                onClick={() => onLanguage(l)}
              >
                {/* Short label on screen; the full language name for screen readers. */}
                <span aria-hidden="true">{st(l === "en" ? "lang.en" : "lang.hi")}</span>
                <span className="vs-sr-only">{l === "en" ? "English" : "हिंदी"}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- header */

export function SiteHeader({
  links,
  academicYear,
  subtitle,
  actions,
}: {
  links: SiteLinks;
  academicYear: string;
  /** e.g. "Officer portal" */
  subtitle?: string;
  /** e.g. sign-in buttons */
  actions?: ReactNode;
}) {
  const { st } = useSharedText();
  return (
    <header className="vs-header">
      <div className="vs-container vs-header-inner">
        <Link to={links.home} className="vs-brand">
          <LogoMark />
          <span className="vs-brand-text">
            <span className="vs-brand-name">{st("brand.name")}</span>
            <span className="vs-brand-tagline">{subtitle ?? st("brand.tagline")}</span>
          </span>
        </Link>
        <div className="vs-header-side">
          <p className="vs-year">
            <VsIcon name="calendar" size={16} />
            {st("header.academicYear", { year: academicYear })}
          </p>
          <nav className="vs-header-links" aria-label={st("header.links")}>
            <SmartLink to={links.help}>{st("header.help")}</SmartLink>
            <SmartLink to={links.faqs}>{st("header.faqs")}</SmartLink>
            <SmartLink to={links.grievance}>{st("header.grievance")}</SmartLink>
          </nav>
          {actions && <div className="vs-header-actions">{actions}</div>}
        </div>
      </div>
    </header>
  );
}

/* ----------------------------------------------------------------- footer */

export function SiteFooter({ links, buildDate }: { links: SiteLinks; buildDate: string }) {
  const { st } = useSharedText();
  const items: Array<[string, string]> = [
    [links.about, st("footer.about")],
    [links.faqs, st("footer.faqs")],
    [links.helpdesk, st("footer.helpdesk")],
    [links.grievance, st("footer.grievance")],
    [links.privacy, st("footer.privacy")],
    [links.terms, st("footer.terms")],
    [links.accessibility, st("footer.accessibility")],
  ];
  return (
    <footer className="vs-footer">
      <div className="vs-container">
        <nav aria-label={st("footer.label")}>
          <ul className="vs-footer-links">
            {items.map(([to, label]) => (
              <li key={label}>
                <SmartLink to={to}>{label}</SmartLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="vs-footer-meta">
          <p className="vs-footer-brand">
            <LogoMark size={32} />
            <span>{st("brand.strip")}</span>
          </p>
          <p>{st("footer.updated", { date: buildDate })}</p>
        </div>
        <p className="vs-footer-disclaimer">{st("footer.disclaimer")}</p>
      </div>
    </footer>
  );
}

/* ------------------------------------------------------------ whole shell */

export function SiteShell({
  lang,
  onLanguage,
  links,
  academicYear,
  buildDate,
  subtitle,
  headerActions,
  tabs,
  children,
}: {
  lang: SharedLang;
  onLanguage: (l: SharedLang) => void;
  links: SiteLinks;
  academicYear: string;
  buildDate: string;
  subtitle?: string;
  headerActions?: ReactNode;
  /** a TabStrip for signed-in users */
  tabs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="vs-root">
      <TopStrip lang={lang} onLanguage={onLanguage} links={links} />
      <SiteHeader links={links} academicYear={academicYear} subtitle={subtitle} actions={headerActions} />
      {tabs}
      <main id="vs-main" tabIndex={-1} className="vs-main">
        {children}
      </main>
      <SiteFooter links={links} buildDate={buildDate} />
    </div>
  );
}

/* -------------------------------------------------------------- tab strip */

export interface TabItem {
  to: string;
  label: string;
  icon?: VsIconName;
  /** match the path exactly */
  end?: boolean;
}

/** The horizontal section tabs under the header (scrolls within itself on phones). */
export function TabStrip({ tabs }: { tabs: TabItem[] }) {
  const { st } = useSharedText();
  return (
    <nav className="vs-tabs" aria-label={st("nav.tabs")}>
      <div className="vs-container">
        <ul>
          {tabs.map((t) => (
            <li key={t.to}>
              <NavLink to={t.to} end={t.end} className={({ isActive }) => (isActive ? "is-active" : undefined)}>
                {t.icon && <VsIcon name={t.icon} size={18} />}
                <span>{t.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}

/* ------------------------------------------------- signed-in page layout */

export interface UserRow {
  label: string;
  value: string | null | undefined;
}

export function UserInfoCard({ rows, onSignOut }: { rows: UserRow[]; onSignOut?: () => void }) {
  const { st } = useSharedText();
  return (
    <section className="vs-usercard" aria-labelledby="vs-usercard-title">
      <h2 id="vs-usercard-title" className="vs-usercard-title">
        <VsIcon name="user" size={18} />
        {st("user.title")}
      </h2>
      <dl>
        {rows.map((r) => (
          <div key={r.label} className="vs-usercard-row">
            <dt>{r.label}</dt>
            <dd className={r.value ? undefined : "is-missing"}>{r.value || st("user.notOnRecord")}</dd>
          </div>
        ))}
      </dl>
      {onSignOut && (
        <button type="button" className="vs-btn vs-btn-secondary vs-btn-block" onClick={onSignOut}>
          <VsIcon name="logout" size={18} />
          {st("user.signOut")}
        </button>
      )}
    </section>
  );
}

export interface SubMenuItem {
  to: string;
  label: string;
  end?: boolean;
}

export function SubMenu({ title, items }: { title: string; items: SubMenuItem[] }) {
  const { st } = useSharedText();
  if (!items.length) return null;
  return (
    <nav className="vs-submenu" aria-label={st("nav.submenu")}>
      <h2 className="vs-submenu-title">{title}</h2>
      <ul>
        {items.map((i) => (
          <li key={i.to}>
            <NavLink to={i.to} end={i.end} className={({ isActive }) => (isActive ? "is-active" : undefined)}>
              <VsIcon name="chevronRight" size={16} />
              <span>{i.label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Left column (user card + section menu), content on the right. Stacks on narrow screens. */
export function SignedInLayout({ aside, children }: { aside: ReactNode; children: ReactNode }) {
  return (
    <div className="vs-container vs-signed">
      <aside className="vs-signed-aside">{aside}</aside>
      <div className="vs-signed-content">{children}</div>
    </div>
  );
}

/** Masks all but the last four digits of a phone number. */
export function maskMobile(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return `${"•".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}
