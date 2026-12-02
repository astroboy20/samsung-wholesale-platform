import SettingsPanel from '@/components/admin/SettingsPanel'

/**
 * Settings page — Server Component shell.
 * Renders the SettingsPanel client component which handles all four tabs:
 * General, Integrations, Users & Permissions, and Audit Log.
 *
 * Requirements: 15.1–15.4
 */
export default function SettingsPage() {
  return (
    <div style={{ padding: '20px 24px' }}>
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#1a2332' }}>
          Settings
        </h2>
        <p style={{ margin: '4px 0 0', fontSize: 10, color: '#8994a2' }}>
          Configure business rules, integrations, admin users, and review the audit trail.
        </p>
      </div>
      <SettingsPanel />
    </div>
  )
}
