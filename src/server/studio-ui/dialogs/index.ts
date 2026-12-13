import { settingsDialogCss, settingsDialogMarkup, settingsDialogScript } from './settings.js';

export interface StudioDialog {
  id: string;
  css: string;
  markup: string;
  script: string;
}

// Dialogs that open from Ctrl K or a canvas button; each is one module.
export const dialogs: StudioDialog[] = [
  { id: 'settings', css: settingsDialogCss, markup: settingsDialogMarkup, script: settingsDialogScript },
];
