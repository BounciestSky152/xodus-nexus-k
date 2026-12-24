import { ArrowBigUp, CornerDownLeft, Delete, KeyboardOff } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { typeableField, typeInto, useLayout } from './handheld';

type Field = HTMLInputElement | HTMLTextAreaElement;
const letters = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const symbols = ['1234567890', '-_.,@:/\'"', '#&?!()+=;'];
// Touch keys never take focus from the field, so its caret stays where it is.
const keep = (event: ReactPointerEvent) => event.preventDefault();

/**
 * Handheld mode's on-screen keyboard. It opens when a text field is tapped or chosen with A,
 * never for a mouse click, and typing on a physical keyboard closes it.
 */
export function TouchKeyboard() {
  const layout = useLayout();
  const [field, setField] = useState<Field>();
  const [shift, setShift] = useState(false);
  const [symbolKeys, setSymbolKeys] = useState(false);
  const pointer = useRef('mouse');
  useEffect(() => {
    if (layout !== 'handheld') { setField(undefined); return; }
    const down = (event: PointerEvent) => { pointer.current = event.pointerType; };
    const click = (event: MouseEvent) => {
      const target = event.target;
      if (!typeableField(target) || target.closest('.touch-keyboard')) return;
      const pad = document.documentElement.hasAttribute('data-gamepad-navigation');
      if (pad || pointer.current === 'touch' || pointer.current === 'pen') { setField(target); setShift(false); setSymbolKeys(false); }
    };
    const key = (event: KeyboardEvent) => { if (event.isTrusted && (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Escape')) setField(undefined); };
    document.addEventListener('pointerdown', down, true); document.addEventListener('click', click, true); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('click', click, true); document.removeEventListener('keydown', key, true); };
  }, [layout]);
  useEffect(() => {
    if (!field) return;
    const root = document.documentElement;
    root.dataset.touchKeyboard = '';
    field.scrollIntoView?.({ block: 'center' });
    // A page change can remove the field; the keyboard goes with it.
    const timer = window.setInterval(() => { if (!field.isConnected) setField(undefined); }, 400);
    return () => { window.clearInterval(timer); delete root.dataset.touchKeyboard; };
  }, [field]);
  if (!field) return null;
  const close = () => { setField(undefined); field.focus({ preventScroll: true }); };
  const press = (key: string) => { typeInto(field, key); if (shift && key.length === 1) setShift(false); };
  const enter = () => {
    for (const type of ['keydown', 'keyup']) field.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true }));
    close();
  };
  const rows = symbolKeys ? symbols : letters;
  return <section className="touch-keyboard" role="dialog" aria-modal="true" aria-label="On-screen keyboard">
    {rows.map((row, index) => <div key={row} className="touch-keyboard-row">
      {index === 2 && !symbolKeys ? <button type="button" className={shift ? 'wide active' : 'wide'} aria-label="Shift" aria-pressed={shift} onPointerDown={keep} onClick={() => setShift(!shift)}><ArrowBigUp /></button> : null}
      {[...row].map(char => { const text = shift ? char.toUpperCase() : char; return <button type="button" key={char} onPointerDown={keep} onClick={() => press(text)}>{text}</button>; })}
      {index === 2 ? <button type="button" className="wide" aria-label="Backspace" onPointerDown={keep} onClick={() => press('Backspace')}><Delete /></button> : null}
    </div>)}
    <div className="touch-keyboard-row">
      <button type="button" className="wide" onPointerDown={keep} onClick={() => setSymbolKeys(!symbolKeys)}>{symbolKeys ? 'ABC' : '?123'}</button>
      <button type="button" className="space" onPointerDown={keep} onClick={() => press(' ')}>Space</button>
      <button type="button" className="wide" aria-label="Enter" onPointerDown={keep} onClick={enter}><CornerDownLeft /></button>
      <button type="button" className="wide" aria-label="Close keyboard" data-gamepad-cancel onPointerDown={keep} onClick={close}><KeyboardOff /></button>
    </div>
  </section>;
}
