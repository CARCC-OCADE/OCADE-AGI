/**
 * Which persisted keys are machine-level UI preferences (#145213).
 *
 * Only these leave localStorage for the machine's shared store, so native
 * Desktop and every browser that opens this machine's Webapp show the same
 * choices. Scoped families keep their scope inside the key name (a
 * `….profile.<name>` or per-connection suffix): only the location changes.
 *
 * Deliberately NOT here (they stay in this browser/window):
 * - credentials, grants and connection config: gateway registry, custom model
 *   endpoints, plugin decisions and preview-script grants, embed permissions;
 * - per-window or per-device runtime state: layout tree, open tiles and tabs,
 *   last route/session, scroll, zoom, pet and popout geometry, keep-awake;
 * - drafts, queues, journals and caches: composer queue, in-flight turns,
 *   pending/prepared submissions, previews, pricing, backend skin cache, the
 *   "provider configured" onboarding cache (each backend answers that itself);
 * - one-off notices: butterbar, update and real-profile prompts.
 */

const SHARED_KEYS: ReadonlySet<string> = new Set([
  // Appearance.
  'ocade-desktop-theme-v2',
  'ocade-desktop-mode-v1',
  'ocade-desktop-profile-themes-v1',
  'ocade-desktop-profile-modes-v1',
  'ocade-desktop-user-themes-v1',
  'ocade.desktop.backdrop.v1',
  'ocade.desktop.chat-text-scale.v1',
  'ocade.desktop.interfaceMode.v1',
  'ocade.desktop.portalAccent.v1',
  'ocade.desktop.portalArtwork.v1',
  'ocade.desktop.portalDensity.v1',
  'ocade.desktop.portalReadingWidth.v1',
  'ocade.desktop.textDirection',
  'ocade.desktop.translucency.v2',
  'ocade.desktop.user-bubble-transparency.v1',
  // Sessions sidebar and profile rail.
  'ocade.desktop.agentShell.v1',
  'ocade.desktop.agentsGroupedByWorkspace',
  'ocade.desktop.profileColors',
  'ocade.desktop.profileOrder',
  'ocade.desktop.profileRailVisible',
  'ocade.desktop.sessionListDensity',
  'ocade.desktop.sessionOrder',
  'ocade.desktop.sessionOrder.manual',
  'ocade.desktop.showAllProfiles',
  'ocade.desktop.sidebarAgentsGrouped.allProfiles',
  'ocade.desktop.sidebarCardRows',
  'ocade.desktop.sidebarGrouping',
  'ocade.desktop.sidebarGrouping.allProfiles',
  'ocade.desktop.sidebarRowMeta',
  'ocade.desktop.sidebarShowAllSessions',
  'ocade.desktop.sidebarShowArchived',
  'ocade.desktop.sidebarSortKey',
  // Status bar.
  'ocade.desktop.statusbarHidden.v2',
  'ocade.desktop.statusbarVisible.v2',
  // Transcript and tools.
  'ocade.desktop.hideThreadTimeline',
  'ocade.desktop.reasoning.collapsedByDefault',
  'ocade.desktop.toolView.hideCodeDiffs',
  'ocade.desktop.toolView.technical',
  // Shell, panes and behaviour.
  'ocade.desktop.alwaysExternalLinks.v1',
  'ocade.desktop.capabilities.catalogCardView',
  'ocade.desktop.composerPopout.enabled',
  'ocade.desktop.composerPopout.gesturesEnabled',
  'ocade.desktop.files.showIgnored',
  'ocade.desktop.keybinds',
  'ocade.desktop.layoutPresets.v2',
  'ocade.desktop.panesFlipped',
  'ocade.desktop.tabStripDefault',
  'ocade.desktop.titlebarAppActions',
  // Guidance: what the user already skipped, saw or dismissed does not come
  // back in every new browser or origin (#145600).
  'ocade-onboarding-skipped-v1',
  'ocade.desktop.guidance.v1',
  'ocade.desktop.tips.last.v1',
  'ocade.desktop.tips.next.v1',
  'ocade.desktop.tips.retired.v1',
  'ocade.desktop.tips.rotation.v1',
  'ocade.desktop.tips.shownAt.v1',
  'ocade.desktop.tours.v1',
  // Sound and media.
  'ocade.desktop.autoSpeakReplies',
  'ocade.desktop.completionSoundVariantId',
  'ocade.desktop.hapticsMuted',
  'ocade.desktop.videoPlaybackSpeed',
  // Model picker.
  'ocade.desktop.collapsed-providers',
  'ocade.desktop.favorite-models',
  // visible-models is a diff against known-models: they only make sense together.
  'ocade.desktop.known-models',
  'ocade.desktop.model-presets',
  'ocade.desktop.visible-models'
])

/** Families whose scope rides in the key suffix (gateway aliases/order/collapsed). */
const SHARED_PREFIXES: readonly string[] = ['ocade.desktop.sidebar.gatewayGroups.v1.']

export function isSharedPreferenceKey(key: string): boolean {
  return SHARED_KEYS.has(key) || SHARED_PREFIXES.some(prefix => key.startsWith(prefix))
}
