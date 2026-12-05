#!/usr/bin/env python3
"""Confronta gli stati raggiunti con e senza la riduzione (costante Riduzione del modello).

uso:  python3 verifica_riduzione.py con_riduzione.txt senza_riduzione.txt

I due file sono uscite di TLC in cui ogni stato e' stato stampato da "Esporta" (SampleRate = 1).
Due stati contano come uguali se hanno gli stessi eventi a meno del numero d'ordine: ogni evento e'
descritto da cio' che dice e da cio' che cita, non dalla posizione in cui e' stato firmato.
Lo script lo lancia verifica_riduzione.sh.
"""
import sys

def parse(s, i):
    """Legge un valore stampato da TLC a partire da s[i]; restituisce (valore, posizione dopo)."""
    n = len(s)
    def ws(i):
        while i < n and s[i] in ' \t\r\n': i += 1
        return i
    def val(i):
        i = ws(i)
        if s.startswith('<<', i):
            i = ws(i + 2); out = []
            while not s.startswith('>>', i):
                v, i = val(i); out.append(v); i = ws(i)
                if s[i] == ',': i = ws(i + 1)
            return out, i + 2
        if s[i] == '{':
            i = ws(i + 1); out = []
            while s[i] != '}':
                v, i = val(i); out.append(v); i = ws(i)
                if s[i] == ',': i = ws(i + 1)
            return out, i + 1
        if s[i] == '[':
            i = ws(i + 1); out = {}
            while s[i] != ']':
                j = i
                while s[j] not in ' \t\r\n|': j += 1
                k = s[i:j]; i = ws(j)
                assert s.startswith('|->', i), s[i:i + 20]
                v, i = val(i + 3); out[k] = v; i = ws(i)
                if s[i] == ',': i = ws(i + 1)
            return out, i + 1
        if s[i] == '"':
            j = s.index('"', i + 1)
            return s[i + 1:j], j + 1
        if s.startswith('TRUE', i): return True, i + 4
        if s.startswith('FALSE', i): return False, i + 5
        j = i + 1 if s[i] == '-' else i
        while j < n and s[j].isdigit(): j += 1
        a = int(s[i:j])
        if s.startswith('..', j):
            k = j + 2
            while k < n and s[k].isdigit(): k += 1
            return list(range(a, int(s[j + 2:k]) + 1)), k
        return a, j
    return val(i)

def canonico(ev, blk, lo, extra):
    """Forma di uno stato che non dipende dai numeri d'ordine degli eventi."""
    sig = {0: 'nessuno', -1: 'inesistente'}
    for i, e in enumerate(ev, 1):
        sig[i] = hash((e['t'], e['by'], e['s1'], e['s2'], e['u'], e['x1'], e['x2'], e['ph'], e['th'], e['late'],
                       sig[e['prev']], sig[e['auth']], sig[e['ref']], tuple(sorted(sig[j] for j in e['past'])),
                       tuple(sorted(e['kb']))))
    coppie = sorted((sig[a], sig[b]) for a, b in lo)   # ordine degli hash tra gli anelli
    blocchi = tuple((b['dev'], sig[b['fr']], b['hon']) for b in blk)
    furti = (tuple(sorted(extra['stolen'])), tuple(sorted((d, sig[f]) for d, f in extra['fr0'].items())))
    return (tuple(sorted(sig[i] for i in range(1, len(ev) + 1))), tuple(coppie), blocchi, furti)

def stati(path):
    t = open(path).read()
    out, k = set(), 0
    while True:
        k = t.find('<< "CONF"', k)
        if k < 0: break
        v, k = parse(t, k)
        out.add(canonico(v[1], v[2], v[3], v[5]))
    return out

if __name__ == '__main__':
    con, senza = stati(sys.argv[1]), stati(sys.argv[2])
    print(f'stati diversi con la riduzione: {len(con)};  senza: {len(senza)}')
    print(f'raggiunti solo senza riduzione: {len(senza - con)};  solo con: {len(con - senza)}')
    sys.exit(0 if con == senza else 1)
