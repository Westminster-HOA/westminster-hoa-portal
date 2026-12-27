/* docs/assets/file-explorer.css */
.cfw-card {
  border: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.12));
  border-radius: 8px;
  overflow: hidden;
  margin: 1.2rem 0;
  background: var(--md-default-bg-color, #fff);
  font-size: 0.85rem;
}
.cfw-header {
  padding: 10px 14px;
  background: var(--md-code-bg-color, rgba(0, 0, 0, 0.04));
  border-bottom: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.12));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.cfw-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.cfw-brand-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.cfw-breadcrumbs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.cfw-crumb {
  background: none;
  border: none;
  color: var(--md-primary-fg-color, #4051b5);
  font-weight: 600;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
}
.cfw-crumb:hover {
  background: rgba(0, 0, 0, 0.06);
}
.cfw-github-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--md-default-fg-color--light, #555) !important;
  text-decoration: none !important;
  padding: 5px;
  border-radius: 5px;
  transition: background 0.12s ease, color 0.12s ease;
  flex-shrink: 0;
}
.cfw-github-link:hover {
  background: rgba(0, 0, 0, 0.06);
  color: var(--md-default-fg-color, #111) !important;
}
.cfw-row {
  display: grid;
  grid-template-columns: 28px 1fr auto auto;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.08));
  text-decoration: none !important;
  color: var(--md-default-fg-color, inherit) !important;
  cursor: pointer;
  transition: background 0.12s ease;
}
.cfw-row:last-child {
  border-bottom: none;
}
.cfw-row:hover {
  background: var(--md-code-bg-color, rgba(0, 0, 0, 0.03));
}
.cfw-name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cfw-meta {
  font-size: 0.75rem;
  opacity: 0.65;
}
.cfw-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
.cfw-action {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--md-primary-fg-color, #4051b5);
}
.cfw-dl-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 3px 6px;
  border-radius: 4px;
  text-decoration: none !important;
  color: var(--md-default-fg-color--light, #555) !important;
  font-size: 0.85rem;
}
.cfw-dl-icon:hover {
  background: rgba(0, 0, 0, 0.08);
  color: var(--md-primary-fg-color, #4051b5) !important;
}
.cfw-empty {
  padding: 18px;
  text-align: center;
  opacity: 0.6;
}
.cfw-modal {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
}
.cfw-modal.hidden {
  display: none;
}
.cfw-modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(15, 18, 24, 0.82);
  backdrop-filter: blur(2px);
}
.cfw-modal-dialog {
  position: relative;
  width: 92vw;
  max-width: 1180px;
  height: 88vh;
  background: #1e2128;
  color: #f3f4f6;
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
}
.cfw-modal-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  background: #14161b;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}
.cfw-modal-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.cfw-modal-title {
  font-weight: 600;
  font-size: 0.9rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cfw-modal-meta {
  font-size: 0.75rem;
  color: #9ca3af;
  flex-shrink: 0;
}
.cfw-modal-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.cfw-modal-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #f3f4f6 !important;
  font-size: 0.8rem;
  font-weight: 600;
  text-decoration: none !important;
  cursor: pointer;
}
.cfw-modal-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.14);
}
.cfw-modal-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.cfw-modal-primary {
  background: var(--md-primary-fg-color, #4051b5);
  border-color: transparent;
}
.cfw-modal-primary:hover {
  filter: brightness(1.1);
}
.cfw-modal-body {
  flex: 1;
  background: #262a33;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: auto;
}
.cfw-preview-frame {
  width: 100%;
  height: 100%;
  border: none;
  background: #ffffff;
}
.cfw-preview-img-wrap {
  padding: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}
.cfw-preview-img-wrap img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 4px;
}
.cfw-preview-fallback {
  text-align: center;
  padding: 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.cfw-fallback-icon {
  font-size: 3rem;
}
.cfw-fallback-name {
  font-size: 1.05rem;
  font-weight: 600;
}
.cfw-fallback-sub {
  font-size: 0.85rem;
  color: #9ca3af;
  margin-bottom: 6px;
}
