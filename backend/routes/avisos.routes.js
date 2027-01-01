const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const router = express.Router();

const tabela = pool.query(`CREATE TABLE IF NOT EXISTS avisos (
  id SERIAL PRIMARY KEY,
  tipo TEXT NOT NULL,
  titulo TEXT NOT NULL,
  texto TEXT NOT NULL,
  valido_ate DATE,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);
tabela.catch(e => console.error('Erro ao criar tabela de avisos:', e.message));

const CAMPOS = `id, tipo, titulo, texto, ativo,
  to_char(valido_ate, 'YYYY-MM-DD') AS valido_ate,
  to_char(criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS data`;

const rota = fn => async (req, res) => {
  try {
    await tabela;
    await fn(req, res);
  } catch (e) {
    console.error('Erro em avisos:', e.message);
    res.status(500).json({ erro: 'Não foi possível concluir. Tente novamente.' });
  }
};

// Só admin e lojista (perfil conferido no banco)
async function equipe(req, res, next) {
  let payload;
  try {
    payload = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET);
  } catch (e) {
    return res.status(401).json({ erro: 'Faça login novamente.' });
  }
  try {
    const r = await pool.query('SELECT role FROM users WHERE id = $1', [payload.sub]);
    if (!['admin', 'lojista'].includes(r.rows[0]?.role)) {
      return res.status(403).json({ erro: 'Acesso restrito.' });
    }
    next();
  } catch (e) {
    res.status(500).json({ erro: 'Erro ao conferir o acesso.' });
  }
}

function validar(body) {
  const { tipo, titulo, texto, valido_ate, ativo } = body || {};
  if (!['promo', 'new-arrival', 'info', 'alert'].includes(tipo)) return null;
  const t = String(titulo || '').trim(), x = String(texto || '').trim();
  if (!t || t.length > 80 || !x || x.length > 500) return null;
  return [tipo, t, x, valido_ate || null, ativo !== false];
}

router.get('/', rota(async (req, res) => {
  const r = await pool.query(`SELECT ${CAMPOS} FROM avisos
    WHERE ativo AND (valido_ate IS NULL OR valido_ate >= (NOW() AT TIME ZONE 'America/Sao_Paulo')::date)
    ORDER BY criado_em DESC`);
  res.json(r.rows);
}));

router.get('/todos', equipe, rota(async (req, res) => {
  const r = await pool.query(`SELECT ${CAMPOS} FROM avisos ORDER BY criado_em DESC`);
  res.json(r.rows);
}));

router.post('/', equipe, rota(async (req, res) => {
  const v = validar(req.body);
  if (!v) return res.status(400).json({ erro: 'Preencha título e texto.' });
  await pool.query('INSERT INTO avisos (tipo, titulo, texto, valido_ate, ativo) VALUES ($1,$2,$3,$4,$5)', v);
  res.json({ ok: true });
}));

router.put('/:id', equipe, rota(async (req, res) => {
  const v = validar(req.body);
  if (!v) return res.status(400).json({ erro: 'Preencha título e texto.' });
  await pool.query('UPDATE avisos SET tipo=$1, titulo=$2, texto=$3, valido_ate=$4, ativo=$5 WHERE id=$6', [...v, Number(req.params.id)]);
  res.json({ ok: true });
}));

router.delete('/:id', equipe, rota(async (req, res) => {
  await pool.query('DELETE FROM avisos WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));

module.exports = router;
