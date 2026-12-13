import type { DesktopTheme } from './types'

// Portal /ds primitives and Figma Brand rev, adapted to readable desktop pairs.
// Dark mode's primary is the lighter blue that reads as text on the navy canvas.
export const portalTheme: DesktopTheme = {
  name: 'portal',
  label: 'OCADE Portal',
  description: 'Portal typography and the new OCADE desktop surfaces',
  colors: {
    background: '#ffffff',
    foreground: '#0a0a0c',
    card: '#fafafa',
    cardForeground: '#171719',
    muted: '#e8e8e8',
    mutedForeground: '#62626b',
    popover: '#fafafa',
    popoverForeground: '#171719',
    primary: '#0000f2',
    primaryForeground: '#f2f2f2',
    secondary: '#e5e5e5',
    secondaryForeground: '#303037',
    accent: '#e8e8e8',
    accentForeground: '#171719',
    border: '#d8d8d8',
    input: '#c5c5c5',
    ring: '#0000f2',
    destructive: '#b3293d',
    destructiveForeground: '#ffffff',
    sidebarBackground: '#eeeeee',
    sidebarBorder: '#d8d8d8',
    userBubble: '#e5e5e5',
    userBubbleBorder: '#d8d8d8'
  },
  darkColors: {
    background: '#000000',
    foreground: '#f5f5f7',
    card: '#0b0b10',
    cardForeground: '#f5f5f7',
    muted: '#141418',
    mutedForeground: '#a3a3ad',
    popover: '#0a0a0e',
    popoverForeground: '#f5f5f7',
    primary: '#7a8cff',
    primaryForeground: '#000000',
    secondary: '#16161b',
    secondaryForeground: '#f5f5f7',
    accent: '#1b1b21',
    accentForeground: '#f5f5f7',
    border: '#23232a',
    input: '#33333c',
    ring: '#7a8cff',
    destructive: '#f0949e',
    destructiveForeground: '#000000',
    sidebarBackground: '#000000',
    sidebarBorder: '#16161c',
    userBubble: '#0f1020',
    userBubbleBorder: '#0f1020'
  },
  typography: {
    fontSans: '"Mona Sans", system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", emoji',
    fontUrl: '',
    lineHeight: '1.5',
    letterSpacing: '0'
  },
  // Palette surfaces only; brand marks and the flat-overlay look belong to the redesigned shell
  // (app/redesign/tokens/color.css), so they follow the shell rather than this skin.
  // `--portal-skin-window` is the redesigned shell's window canvas (rails and band): dark is the pages'
  // pure black (the OCADE black/white/blue palette), light a near-white #f7f7f8. The panels are
  // derived from it and from the background above (#000000, the stage), with the brand blue tint. Nothing outside the
  // redesign reads it.
  customCSS: `
    :root {
      --ui-bg-chrome: var(--theme-background-seed);
      --ui-bg-elevated: var(--theme-elevated-seed);
      --portal-skin-window: #f7f7f8;
    }
    :root.dark {
      --portal-skin-window: #000000;
    }
  `
}
