#!/usr/bin/env python3
"""Stampa in forma compatta il controesempio contenuto in un file di uscita di TLC.

uso:  ./esegui.sh S4_ladro_proprietario > uscita.txt ; python3 leggi_traccia.py uscita.txt

Per ogni passo mostra solo l'evento nuovo (o il blocco, o il furto) e lo stato calcolato dal modello.
Evento: <<numero, tipo, chi firma, posto1, posto2, utente, bersaglio, [auth, past, ph, chi]>>
  tipo: CG crea gruppo, Add aggiunge, Rem rimuove, Ann annulla un anello, AcC riprende un anello, Leave esce,
        Acc accetta, Exp spesa, Pay registra pagamento, Conf conferma, Void annulla pagamento
  auth = -1 e ph = TRUE: cita un hash che non esiste;  chi: h onesto, t ladro, m utente malevolo
"""
import re, sys

def campo(st, nome):
    m = re.search(r'/\\ ' + nome + r' = (.*?)(?=\n/\\ |\n\n|\Z)', st, re.S)
    return re.sub(r'\s+', ' ', m.group(1)).strip() if m else ''

def eventi(txt):
    # divide <<  << 1, ... >>, << 2, ... >> >> negli eventi
    out, depth, cur = [], 0, ''
    i = 0
    body = txt.strip()
    body = body[2:-2] if body.startswith('<<') else body
    while i < len(body):
        if body.startswith('<<', i): depth += 1; cur += '<<'; i += 2; continue
        if body.startswith('>>', i):
            depth -= 1; cur += '>>'; i += 2
            if depth == 0: out.append(cur.strip(' ,')); cur = ''
            continue
        cur += body[i]; i += 1
    return out

def main(path):
    t = open(path).read()
    k = t.find('Error: Invariant')
    if k < 0:
        print('nessun controesempio in', path); return
    stati = re.split(r'\nState \d+: ', t[k:])[1:]
    prima_ev, prima_bl, prima_rub = [], '', ''
    for n, st in enumerate(stati, 1):
        ev = eventi(campo(st, 'eventi'))
        bl, rub = campo(st, 'blocchi'), campo(st, 'rubati')
        azione = st.split('\n')[0]
        nome = re.match(r'<(\w+)', azione)
        print(f'--- passo {n} ({nome.group(1) if nome else "inizio"})')
        if n == 1:
            for e in ev: print('   ', e)
        else:
            for e in ev[len(prima_ev):]: print('    NUOVO EVENTO', e)
            if bl != prima_bl: print('    BLOCCHI', bl)
            if rub != prima_rub: print('    RUBATI', rub)
        for c in ['registro', 'titolari', 'inAttesa', 'lacunaRegistro', 'autoriLacune', 'inSospeso', 'speseValide',
                  'pagamentiContati', 'annullati', 'saldi', 'esito']:
            print(f'      {c} = {campo(st, c)}')
        prima_ev, prima_bl, prima_rub = ev, bl, rub

if __name__ == '__main__':
    main(sys.argv[1])
