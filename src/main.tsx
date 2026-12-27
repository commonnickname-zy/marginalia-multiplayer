import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { recallMember } from './app/rememberedMember';
import { Root } from './app/Root';
import { applyPalette } from './theme/applyPalette';
import { paletteOf } from './theme/palette';
import { loadTheme } from './theme/themes';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/margin.css';
import './styles/shelf.css';
import './styles/account.css';
import './styles/fermat.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

// Before the first paint: a dark theme must not start with a bright flash.
const member = recallMember();
const theme = member && loadTheme(member.member.id);
if (theme) applyPalette(paletteOf(theme));

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
