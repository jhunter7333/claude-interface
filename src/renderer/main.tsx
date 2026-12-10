import { render } from 'preact';
import './styles/board.css';
import './styles/cards.css';
import './styles/away.css';
import { App } from './app';
import { guardDrops } from './guards';
guardDrops(document);
render(<App />, document.getElementById('root')!);
