const rateLimit = require('express-rate-limit');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const cors = require('cors');

const express = require('express');
require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
});

const app = express();
app.set('trust proxy', 1);

// Permite que o app (principalmente a versão web) chame a API.
app.use(cors());
app.use(express.json());

// Limite para login e cadastro: dificulta tentar senhas e adivinhar o código de acesso
const limiteLogin = rateLimit({
    windowMs: 15 * 60 * 1000, // 15min
    max: 10, // no máximo 10 tentativas por IP a cada 15min
    message: { erro: 'Muitas tentativas. Tente novamente mais tarde.' }
});

// Verifica se quem está chamando respostas tem o token válido
// Se não houver token, o token for inválido e/ou tiver expirado, retorna erro 401; se for válido, executa next(), permitindo que a requisição continue para a rota.
// Se a adm não existir mais no banco de dados, recusa o acesso mesmo que o token seja válido

async function verificarToken(req, res, next) {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
        return res.status(401).json({ erro: 'Token não fornecido' });
    }

    try {
        const dadosToken = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
        const resultado = await pool.query(
            'SELECT id, aprovada, admin FROM pesquisadoras WHERE id = $1',
            [dadosToken.id]
        );

        if (resultado.rows.length === 0) {
            return res.status(401).json({ erro: 'Pesquisadora/administradora não encontrada' });
        }

        if (!resultado.rows[0].aprovada) {
            return res.status(403).json({ erro: 'Cadastro ainda não aprovado' });
        }

        req.pesquisadora = resultado.rows[0];
        next();

    } catch (erro) {
        return res.status(401).json({ erro: 'Token inválido' });
    }
}

// Só deixa passar quem é admin
function exigirAdmin(req, res, next) {
    if (!req.pesquisadora.admin) {
        return res.status(403).json({ erro: 'Apenas administradoras têm permissão para isso' });
    }
    next();
}

app.get('/', (req, res) => {
    res.send('API rodando!');
});

// SALVA uma resposta nova (uma vítima, um preenchimento):

// respostas precisa existir (não pode ser vazio) e a localização é opcional
app.post('/respostas', async (req, res) => {
    try {
        const { respostas, latitude, longitude } = req.body;

        if (!respostas || typeof respostas !== 'object' || Object.keys(respostas).length === 0) {
            return res.status(400).json({ erro: 'Respostas inválidas ou não enviadas' });
        }

        const semLocalizacao = latitude == null && longitude == null;

        if (!semLocalizacao && (typeof latitude !== 'number' || typeof longitude !== 'number')) {
            return res.status(400).json({ erro: 'Latitude e longitude precisam ser números válidos' });
        }

        const resultado = await pool.query(
            'INSERT INTO respostas (respostas, latitude, longitude) VALUES ($1, $2, $3) RETURNING *',
            [respostas, latitude ?? null, longitude ?? null]
        );

        res.json(resultado.rows[0]);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

// BUSCA todas as respostas já salvas (todas as vítimas, todos os preenchimentos), das mais recentes para as mais antigas:
app.get('/respostas', verificarToken, async (req, res) => {
    try {
        const resultado = await pool.query('SELECT * FROM respostas ORDER BY criado_em DESC');
        res.json(resultado.rows);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

// Acesso das pesquisadoras
// cadastro: sem código de acesso: a conta fica pendente até uma adm aprovar
app.post('/pesquisadoras/cadastro', limiteLogin, async (req, res) => {
    try {
        const { email, senha } = req.body;

        if (typeof email !== 'string' || !email.trim() || typeof senha !== 'string' || senha.length < 8) {
            return res.status(400).json({ erro: 'Informe um e-mail e uma senha com pelo menos 8 caracteres' });
        }

        const senhaCriptografada = await bcrypt.hash(senha, 10);

        const resultado = await pool.query(
            'INSERT INTO pesquisadoras (email, senha) VALUES ($1, $2) RETURNING id, email',
            [email.trim(), senhaCriptografada]
        );

        res.status(201).json({
            ...resultado.rows[0],
            mensagem: 'Cadastro enviado. Aguarde a aprovação de uma administradora.'
        });        
    } catch (erro) {
        // 23505 = violação de unicidade (e-mail já cadastrado)
        if (erro.code === '23505') {
            return res.status(409).json({ erro: 'Este e-mail já está cadastrado' });
        }
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

// login
app.post('/pesquisadoras/login', limiteLogin, async (req, res) => {
    try {
        const { email, senha } = req.body;

        if (typeof email !== 'string' || typeof senha !== 'string' || !email.trim() || !senha) {
            return res.status(400).json({ erro: 'Informe e-mail e senha' });
        }

        const resultado = await pool.query(
            'SELECT * FROM pesquisadoras WHERE email = $1',
            [email.trim()]
        );

        if (resultado.rows.length === 0) {
            return res.status(401).json({ erro: 'E-mail ou senha inválidos' });
        }

        const pesquisadora = resultado.rows[0];
        const senhaCorreta = await bcrypt.compare(senha, pesquisadora.senha);

        if (!senhaCorreta) {
            return res.status(401).json({ erro: 'E-mail ou senha inválidos' });
        }

        if (!pesquisadora.aprovada) {
            return res.status(403).json({ erro: 'Seu cadastro ainda não foi aprovado por uma administradora' });
        }

        // JWT_SECRET: autenticador de tokens
        const token = jwt.sign({ id: pesquisadora.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
        res.json({ token, admin: pesquisadora.admin });

    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

app.get('/pesquisadoras/pendentes', verificarToken, exigirAdmin, async (req, res) => {
    try {
        const resultado = await pool.query(
            'SELECT id, email FROM pesquisadoras WHERE aprovada = false ORDER BY id'
        );
        res.json(resultado.rows);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

// Aprova um cadastro pendente
app.post('/pesquisadoras/:id/aprovar', verificarToken, exigirAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            return res.status(400).json({ erro: 'Id inválido' });
        }

        const resultado = await pool.query(
            'UPDATE pesquisadoras SET aprovada = true WHERE id = $1 RETURNING id, email',
            [id]
        );

        if (resultado.rows.length === 0) {
            return res.status(404).json({ erro: 'Cadastro não encontrado' });
        }
        res.json(resultado.rows[0]);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

// Recusa um cadastro pendente (apaga a conta; só apaga as ainda não aprovadas)
app.delete('/pesquisadoras/:id/recusar', verificarToken, exigirAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            return res.status(400).json({ erro: 'Id inválido' });
        }

        const resultado = await pool.query(
            'DELETE FROM pesquisadoras WHERE id = $1 AND aprovada = false RETURNING id',
            [id]
        );

        if (resultado.rows.length === 0) {
            return res.status(404).json({ erro: 'Cadastro pendente não encontrado' });
        }
        res.json({ ok: true });
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

// Lista as pesquisadoras aprovadas (só administradora)
app.get('/pesquisadoras', verificarToken, exigirAdmin, async (req, res) => {
    try {
        const resultado = await pool.query(
            'SELECT id, email, admin FROM pesquisadoras WHERE aprovada = true ORDER BY id'
        );
        res.json(resultado.rows);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

// Torna uma pesquisadora aprovada administradora
app.post('/pesquisadoras/:id/tornar-admin', verificarToken, exigirAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            return res.status(400).json({ erro: 'Id inválido' });
        }

        const resultado = await pool.query(
            'UPDATE pesquisadoras SET admin = true WHERE id = $1 AND aprovada = true RETURNING id, email, admin',
            [id]
        );

        if (resultado.rows.length === 0) {
            return res.status(404).json({ erro: 'Pesquisadora aprovada não encontrada' });
        }
        res.json(resultado.rows[0]);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

// Tira o cargo de administradora (nunca da última)
app.post('/pesquisadoras/:id/remover-admin', verificarToken, exigirAdmin, async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) {
            return res.status(400).json({ erro: 'Id inválido' });
        }

        const resultado = await pool.query(
            `UPDATE pesquisadoras SET admin = false WHERE id = $1 AND admin = true AND (SELECT COUNT(*) FROM pesquisadoras WHERE admin = true) > 1 RETURNING id, email, admin`,
            [id]
        );

        if (resultado.rows.length === 0) {
            return res.status(400).json({ erro: 'Não foi possível: a pessoa não é administradora ou é a única administradora.' });
        }
        res.json(resultado.rows[0]);
    } catch (erro) {
        console.error(erro);
        res.status(500).json({ erro: 'Erro interno no servidor' });
    }
});

if (require.main === module) {
    const PORTA = process.env.PORT || 3000;
    app.listen(PORTA, () => {
        console.log(`Servidor rodando na porta ${PORTA}`);
    });
}
module.exports = app;