/**
 * NEXUS BackgroundSwitcher — Header & Mobile Drawer Theme Selector
 * Renders a compact pill control in the top navigation bar (and mirrored mobile drawer)
 * for switching between the 7 procedural pixel-ASCII themes or turning off the animation.
 */
(function (global) {
    'use strict';

    const FALLBACK_THEMES = [
        { id: 'butterfly', label: 'Butterfly', dotColor: '#3b82f6' },
        { id: 'koi', label: 'Koi', dotColor: '#f59e0b' },
        { id: 'jellyfish', label: 'Jellyfish', dotColor: '#d946ef' },
        { id: 'dragonfly', label: 'Dragonfly', dotColor: '#10b981' },
        { id: 'frog', label: 'Frog', dotColor: '#22c55e' },
        { id: 'crane', label: 'Crane', dotColor: '#e5e7eb' },
        { id: 'crab', label: 'Crab', dotColor: '#ef4444' }
    ];

    const ICON_OFF =
        '<svg class="nbs-off-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
        '<circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.35"/>' +
        '<path d="M4.1 11.9L11.9 4.1" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>' +
        '</svg>';

    const ICON_CHEVRON =
        '<svg class="nbs-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
        '<path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';

    const ICON_CHECK =
        '<svg class="nbs-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
        '<path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';

    function injectStyles() {
        if (document.getElementById('nexus-bg-switcher-styles')) return;
        const style = document.createElement('style');
        style.id = 'nexus-bg-switcher-styles';
        style.textContent = `
            .nbs-wrap {
                position: relative;
                display: inline-flex;
                align-items: center;
            }
            .nbs-trigger {
                display: inline-flex;
                align-items: center;
                gap: 7px;
                height: 32px;
                padding: 0 11px;
                border-radius: 9999px;
                border: 1px solid rgba(255, 255, 255, 0.12);
                background: rgba(16, 16, 20, 0.72);
                color: #f4f4f5;
                font-family: 'Inter', sans-serif;
                font-size: 12.5px;
                font-weight: 500;
                line-height: 1;
                white-space: nowrap;
                cursor: pointer;
                backdrop-filter: blur(10px);
                -webkit-backdrop-filter: blur(10px);
                transition: border-color 180ms ease, background-color 180ms ease, transform 180ms ease;
            }
            @media (min-width: 768px) {
                .nbs-trigger {
                    height: 36px;
                    padding: 0 13px;
                    font-size: 13px;
                }
            }
            .nbs-trigger:hover {
                border-color: rgba(255, 255, 255, 0.24);
                background: rgba(28, 28, 34, 0.85);
            }
            .nbs-trigger[aria-expanded="true"] {
                border-color: rgba(255, 255, 255, 0.28);
                background: rgba(30, 30, 36, 0.92);
            }
            .nbs-dot {
                width: 7px;
                height: 7px;
                border-radius: 9999px;
                flex-shrink: 0;
                display: inline-block;
            }
            .nbs-off-icon {
                width: 13px;
                height: 13px;
                color: #71717a;
                flex-shrink: 0;
            }
            .nbs-prefix {
                color: #9ca3af;
                font-weight: 400;
                display: none;
            }
            @media (min-width: 540px) {
                .nbs-prefix {
                    display: inline;
                }
            }
            .nbs-active-label {
                color: #f4f4f5;
                font-weight: 500;
            }
            .nbs-trigger.is-off .nbs-active-label {
                color: #a1a1aa;
            }
            .nbs-chevron {
                width: 13px;
                height: 13px;
                color: #71717a;
                flex-shrink: 0;
                transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1), color 180ms ease;
            }
            .nbs-trigger:hover .nbs-chevron,
            .nbs-trigger[aria-expanded="true"] .nbs-chevron {
                color: #d4d4d8;
            }
            .nbs-trigger[aria-expanded="true"] .nbs-chevron {
                transform: rotate(180deg);
            }
            /* Hover Tooltip */
            .nbs-tooltip {
                position: absolute;
                top: calc(100% + 9px);
                right: 0;
                padding: 6px 10px;
                border-radius: 8px;
                background: rgba(16, 16, 20, 0.96);
                border: 1px solid rgba(255, 255, 255, 0.12);
                color: #e4e4e7;
                font-family: 'Inter', sans-serif;
                font-size: 11.5px;
                font-weight: 500;
                line-height: 1.25;
                white-space: nowrap;
                pointer-events: none;
                opacity: 0;
                transform: translateY(-3px);
                box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
                transition: opacity 150ms ease, transform 150ms ease;
                z-index: 60;
            }
            @media (hover: hover) and (pointer: fine) {
                .nbs-wrap:not(.is-open):hover .nbs-tooltip,
                .nbs-trigger:focus-visible + .nbs-tooltip {
                    opacity: 1;
                    transform: translateY(0);
                }
            }
            /* Elevated Popover Dropdown */
            .nbs-popover {
                position: absolute;
                top: calc(100% + 10px);
                right: 0;
                width: 214px;
                padding: 6px;
                border-radius: 16px;
                background: rgba(15, 15, 19, 0.94);
                border: 1px solid rgba(255, 255, 255, 0.12);
                box-shadow: 0 22px 48px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.04);
                backdrop-filter: blur(20px) saturate(1.15);
                -webkit-backdrop-filter: blur(20px) saturate(1.15);
                z-index: 70;
                opacity: 0;
                visibility: hidden;
                transform: translateY(-6px) scale(0.97);
                transform-origin: top right;
                transition: opacity 180ms cubic-bezier(0.16, 1, 0.3, 1), transform 180ms cubic-bezier(0.16, 1, 0.3, 1), visibility 180ms;
            }
            .nbs-wrap.is-open .nbs-popover {
                opacity: 1;
                visibility: visible;
                transform: translateY(0) scale(1);
            }
            .nbs-option {
                display: flex;
                align-items: center;
                gap: 10px;
                width: 100%;
                padding: 8px 10px;
                border: none;
                border-radius: 10px;
                background: transparent;
                color: #d4d4d8;
                font-family: 'Inter', sans-serif;
                font-size: 13px;
                font-weight: 500;
                text-align: left;
                cursor: pointer;
                transition: background-color 140ms ease, color 140ms ease;
            }
            .nbs-option:hover,
            .nbs-option:focus-visible {
                background: rgba(255, 255, 255, 0.08);
                color: #ffffff;
            }
            .nbs-option.is-active {
                color: #ffffff;
                background: rgba(255, 255, 255, 0.05);
            }
            .nbs-option-label {
                flex: 1;
            }
            .nbs-check {
                width: 14px;
                height: 14px;
                color: #f4f4f5;
                flex-shrink: 0;
                opacity: 0;
            }
            .nbs-option.is-active .nbs-check {
                opacity: 1;
            }
            .nbs-divider {
                height: 1px;
                margin: 5px 6px;
                background: rgba(255, 255, 255, 0.08);
            }
            /* Mobile Drawer Mirrored Switcher */
            .nbs-mobile-block {
                border-bottom: 1px solid rgba(255, 255, 255, 0.1);
                padding: 16px 0;
            }
            .nbs-mobile-trigger {
                width: 100%;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                background: transparent;
                border: none;
                color: #ffffff;
                padding: 4px 0;
                cursor: pointer;
                text-align: left;
            }
            .nbs-mobile-title {
                font-family: 'Syne', sans-serif;
                font-size: 22px;
                font-weight: 700;
                letter-spacing: -0.02em;
                line-height: 1.1;
            }
            .nbs-mobile-pill {
                display: inline-flex;
                align-items: center;
                gap: 7px;
                padding: 6px 11px;
                border-radius: 9999px;
                border: 1px solid rgba(255, 255, 255, 0.12);
                background: rgba(255, 255, 255, 0.04);
                font-family: 'Inter', sans-serif;
                font-size: 12.5px;
                font-weight: 500;
                color: #e4e4e7;
            }
            .nbs-mobile-trigger[aria-expanded="true"] .nbs-chevron {
                transform: rotate(180deg);
            }
            .nbs-mobile-list {
                display: none;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 6px;
                margin-top: 12px;
                padding: 8px;
                border-radius: 16px;
                border: 1px solid rgba(255, 255, 255, 0.1);
                background: rgba(15, 15, 19, 0.85);
            }
            .nbs-mobile-list.is-open {
                display: grid;
            }
            .nbs-mobile-list .nbs-divider-full {
                grid-column: 1 / -1;
                height: 1px;
                margin: 2px 4px;
                background: rgba(255, 255, 255, 0.08);
            }
            .nbs-mobile-list .nbs-option-off {
                grid-column: 1 / -1;
            }
        `;
        document.head.appendChild(style);
    }

    class BackgroundSwitcher {
        constructor(options = {}) {
            this.themes = global.NEXUS_BG_THEMES || FALLBACK_THEMES;
            this.headerMount = options.headerMount || document.getElementById('bg-switcher-mount');
            this.mobileMount = options.mobileMount || document.getElementById('mobile-bg-switcher-mount');
            this.isOpen = false;
            this.mobileOpen = false;

            this._onDocClick = this._handleDocClick.bind(this);
            this._onKeyDown = this._handleKeyDown.bind(this);
            this._onThemeSync = this._syncUI.bind(this);

            injectStyles();
            this._renderHeader();
            this._renderMobile();
            this._syncUI();

            document.addEventListener('click', this._onDocClick);
            document.addEventListener('keydown', this._onKeyDown);
            global.addEventListener('nexus:bg-theme-change', this._onThemeSync);
        }

        _getActiveTheme() {
            if (global.nexusAmbientBg && typeof global.nexusAmbientBg.getTheme === 'function') {
                return global.nexusAmbientBg.getTheme();
            }
            try {
                const saved = localStorage.getItem(global.NEXUS_BG_STORAGE_KEY || 'nexus-bg-theme');
                if (saved) return saved;
            } catch (e) {}
            if (typeof global.matchMedia === 'function' && global.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                return 'off';
            }
            return 'butterfly';
        }

        _selectTheme(themeId) {
            if (global.nexusAmbientBg && typeof global.nexusAmbientBg.setTheme === 'function') {
                global.nexusAmbientBg.setTheme(themeId);
            } else {
                try {
                    localStorage.setItem(global.NEXUS_BG_STORAGE_KEY || 'nexus-bg-theme', themeId);
                } catch (e) {}
                this._syncUI();
            }
            this._closeDesktop();
        }

        _buildOptionsHtml(isMobile) {
            let html = '';
            for (let i = 0; i < this.themes.length; i++) {
                const t = this.themes[i];
                html +=
                    '<button type="button" class="nbs-option" role="menuitemradio" aria-checked="false" data-bg-theme="' + t.id + '">' +
                        '<span class="nbs-dot" style="background:' + t.dotColor + ';box-shadow:0 0 8px ' + t.dotColor + '88"></span>' +
                        '<span class="nbs-option-label">' + t.label + '</span>' +
                        ICON_CHECK +
                    '</button>';
            }
            html += isMobile ? '<div class="nbs-divider-full" role="separator"></div>' : '<div class="nbs-divider" role="separator"></div>';
            html +=
                '<button type="button" class="nbs-option' + (isMobile ? ' nbs-option-off' : '') + '" role="menuitemradio" aria-checked="false" data-bg-theme="off">' +
                    ICON_OFF +
                    '<span class="nbs-option-label">Turn off</span>' +
                    ICON_CHECK +
                '</button>';
            return html;
        }

        _renderHeader() {
            if (!this.headerMount) return;
            const tooltipId = 'nbs-tooltip-desktop';
            this.headerMount.innerHTML =
                '<div class="nbs-wrap" id="nbs-desktop-wrap">' +
                    '<button type="button" class="nbs-trigger" id="nbs-desktop-trigger" aria-haspopup="menu" aria-expanded="false" aria-describedby="' + tooltipId + '" aria-label="Background theme">' +
                        '<span class="nbs-indicator" id="nbs-desktop-indicator"></span>' +
                        '<span class="nbs-prefix">Background</span>' +
                        '<span class="nbs-active-label" id="nbs-desktop-label">Butterfly</span>' +
                        ICON_CHEVRON +
                    '</button>' +
                    '<div class="nbs-tooltip" id="' + tooltipId + '" role="tooltip">Change or turn off the background animation</div>' +
                    '<div class="nbs-popover" id="nbs-desktop-menu" role="menu" aria-label="Background animation theme">' +
                        this._buildOptionsHtml(false) +
                    '</div>' +
                '</div>';

            this.desktopWrap = this.headerMount.querySelector('#nbs-desktop-wrap');
            this.desktopTrigger = this.headerMount.querySelector('#nbs-desktop-trigger');
            this.desktopIndicator = this.headerMount.querySelector('#nbs-desktop-indicator');
            this.desktopLabel = this.headerMount.querySelector('#nbs-desktop-label');
            this.desktopMenu = this.headerMount.querySelector('#nbs-desktop-menu');

            this.desktopTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                if (this.isOpen) {
                    this._closeDesktop();
                } else {
                    this._openDesktop();
                }
            });

            this.desktopMenu.querySelectorAll('[data-bg-theme]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this._selectTheme(btn.getAttribute('data-bg-theme'));
                });
            });
        }

        _renderMobile() {
            if (!this.mobileMount) return;
            this.mobileMount.innerHTML =
                '<div class="nbs-mobile-block">' +
                    '<button type="button" class="nbs-mobile-trigger" id="nbs-mobile-trigger" aria-expanded="false" aria-controls="nbs-mobile-list">' +
                        '<span class="nbs-mobile-title">Background</span>' +
                        '<span class="nbs-mobile-pill">' +
                            '<span class="nbs-indicator" id="nbs-mobile-indicator"></span>' +
                            '<span id="nbs-mobile-label">Butterfly</span>' +
                            ICON_CHEVRON +
                        '</span>' +
                    '</button>' +
                    '<div class="nbs-mobile-list" id="nbs-mobile-list" role="menu" aria-label="Background animation theme">' +
                        this._buildOptionsHtml(true) +
                    '</div>' +
                '</div>';

            this.mobileTrigger = this.mobileMount.querySelector('#nbs-mobile-trigger');
            this.mobileIndicator = this.mobileMount.querySelector('#nbs-mobile-indicator');
            this.mobileLabel = this.mobileMount.querySelector('#nbs-mobile-label');
            this.mobileList = this.mobileMount.querySelector('#nbs-mobile-list');

            this.mobileTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                this.mobileOpen = !this.mobileOpen;
                this.mobileTrigger.setAttribute('aria-expanded', String(this.mobileOpen));
                this.mobileList.classList.toggle('is-open', this.mobileOpen);
                if (this.mobileOpen) {
                    requestAnimationFrame(() => {
                        this.mobileList.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                    });
                }
            });

            this.mobileList.querySelectorAll('[data-bg-theme]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this._selectTheme(btn.getAttribute('data-bg-theme'));
                });
            });
        }

        _openDesktop() {
            if (!this.desktopWrap) return;
            this.isOpen = true;
            this.desktopWrap.classList.add('is-open');
            this.desktopTrigger.setAttribute('aria-expanded', 'true');
            const activeBtn = this.desktopMenu.querySelector('.nbs-option.is-active') || this.desktopMenu.querySelector('.nbs-option');
            if (activeBtn) {
                requestAnimationFrame(() => activeBtn.focus());
            }
        }

        _closeDesktop(restoreFocus = false) {
            if (!this.desktopWrap || !this.isOpen) return;
            this.isOpen = false;
            this.desktopWrap.classList.remove('is-open');
            this.desktopTrigger.setAttribute('aria-expanded', 'false');
            if (restoreFocus && this.desktopTrigger) {
                this.desktopTrigger.focus();
            }
        }

        _handleDocClick(e) {
            if (this.isOpen && this.desktopWrap && !this.desktopWrap.contains(e.target)) {
                this._closeDesktop();
            }
        }

        _handleKeyDown(e) {
            if (!this.isOpen) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                this._closeDesktop(true);
                return;
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
                const items = Array.from(this.desktopMenu.querySelectorAll('[data-bg-theme]'));
                if (!items.length) return;
                e.preventDefault();
                const currentIdx = items.indexOf(document.activeElement);
                let nextIdx = 0;
                if (e.key === 'ArrowDown') nextIdx = currentIdx >= 0 ? (currentIdx + 1) % items.length : 0;
                else if (e.key === 'ArrowUp') nextIdx = currentIdx >= 0 ? (currentIdx - 1 + items.length) % items.length : items.length - 1;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = items.length - 1;
                items[nextIdx].focus();
            }
        }

        _syncUI() {
            const activeId = this._getActiveTheme();
            const themeObj = this.themes.find((t) => t.id === activeId);
            const isOff = activeId === 'off' || !themeObj;
            const displayLabel = isOff ? 'Off' : themeObj.label;

            const indicatorHtml = isOff
                ? ICON_OFF
                : '<span class="nbs-dot" style="background:' + themeObj.dotColor + ';box-shadow:0 0 8px ' + themeObj.dotColor + '99"></span>';

            if (this.desktopTrigger) {
                this.desktopTrigger.classList.toggle('is-off', isOff);
                this.desktopIndicator.innerHTML = indicatorHtml;
                this.desktopLabel.textContent = displayLabel;
            }
            if (this.mobileTrigger) {
                this.mobileIndicator.innerHTML = indicatorHtml;
                this.mobileLabel.textContent = displayLabel;
            }

            [this.headerMount, this.mobileMount].forEach((mount) => {
                if (!mount) return;
                mount.querySelectorAll('[data-bg-theme]').forEach((btn) => {
                    const active = btn.getAttribute('data-bg-theme') === (isOff ? 'off' : themeObj.id);
                    btn.classList.toggle('is-active', active);
                    btn.setAttribute('aria-checked', String(active));
                });
            });
        }

        destroy() {
            document.removeEventListener('click', this._onDocClick);
            document.removeEventListener('keydown', this._onKeyDown);
            global.removeEventListener('nexus:bg-theme-change', this._onThemeSync);
        }
    }

    function boot() {
        if (!global.nexusBackgroundSwitcher) {
            global.nexusBackgroundSwitcher = new BackgroundSwitcher();
        }
    }

    global.BackgroundSwitcher = BackgroundSwitcher;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
