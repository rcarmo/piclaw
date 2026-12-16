import { html, render } from '../../../web/src/vendor/preact-htm.js';
import { SettingsDialogContent } from '../../../web/src/components/settings-dialog.js';
import { requestOpenSettingsDialog } from '../../../web/src/components/settings-dialog-events.js';
import { registerSettingsPane } from '../../../web/src/components/settings/pane-registry.js';
import { ComposeBox } from '../../../web/src/components/compose-box.js';
import { publishModelPickerScope } from '../../../web/src/ui/model-picker-scope.js';

const params = new URL(window.location.href).searchParams;
const root = document.getElementById('root');
if (params.has('compose')) {
  Object.assign(window, { publishModelPickerScope });
  render(html`<footer style="position:fixed; bottom:0; width:100%"><${ComposeBox}
    activeModel=${params.get('current')} currentChatJid=${params.get('chat')}
    capabilities=${{ speech: false, modelPicker: true, commandReference: false }}
    onSubmitIntercept=${async () => { document.body.dataset.sent = params.get('current'); return true; }} />
  </footer>`, root);
} else {
  registerSettingsPane({ id: 'fixture-addon', label: 'Fixture add-on', icon: '', component: () => html`<p>Fixture add-on pane</p>` });
  requestOpenSettingsDialog({ section: params.get('section') || 'delegate' });
  render(html`<${SettingsDialogContent} variant="tab" />`, root);
}
