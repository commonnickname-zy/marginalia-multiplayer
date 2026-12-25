import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './app/Root';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/margin.css';
import './styles/shelf.css';
import './styles/account.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
