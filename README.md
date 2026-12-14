# Horário Escolar — Planejamento e Grade de Aulas

Aplicação web em **React + Vite + TypeScript** para criação automática e ajuste manual de horários escolares (Ensino Fundamental II e Ensino Médio).

## Regras já configuradas
- **Ensino Fundamental II (6º ao 9º ano):** 27 aulas semanais (5 aulas/dia + 6ª aula em 2 dias), intervalo de **30 min às `09:00–09:30`** (após 2ª aula).
- **1ª e 2ª Séries — Ensino Médio:** 31 aulas semanais (6 aulas/dia + 7ª aula em 1 dia), intervalo de **30 min às `09:50–10:20`** (após 3ª aula).
- **3ª Série — Ensino Médio:** 37 aulas semanais (7 aulas/dia pela manhã + 2 aulas à tarde na **Terça-feira**: **Filosofia** e **Sociologia**), intervalo de **30 min às `09:50–10:20`**.
- **Motor de geração (`src/engine/solver.ts`):** minimiza janelas por turno (manhã e tarde separados), respeita disponibilidade de cada professor (Disponível / Indisponível / Evitar), agrupa aulas geminadas, respeita limite diário por disciplina e preserva aulas travadas (cadeado).
- **Recursos do painel:** tema claro institucional e modo escuro, edição e criação de disciplinas e professores, matriz de disponibilidade interativa (clique e arraste), trocas manuais com verificação de conflitos em tempo real, desfazer (`Ctrl+Z`), impressão A4, exportação CSV (Excel pt-BR) e backup JSON.

## Como executar localmente
```bash
npm install
npm run dev
```

## Build de produção (site estático)
```bash
npm run build
```
A pasta `dist/` gerada pode ser publicada gratuitamente na Vercel, Netlify (inclusive via Netlify Drop), Cloudflare Pages ou GitHub Pages.
