import { render } from 'preact';
import './styles/board.css';
import './styles/cards.css';
import './styles/away.css';
import './styles/todo.css';
import './styles/decisions.css';
import { Capture } from './components/Capture';
import { App } from './app';
import { guardDrops } from './guards';
guardDrops(document);
// Quick capture (owner 10 Dec) is the same page in its own small window.
render(location.hash === '#capture' ? <Capture /> : <App />, document.getElementById('root')!);
