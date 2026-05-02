# 🛒 GarimpoML — Buscador de Produtos Usados Funcionais

Encontre produtos usados no **Mercado Livre** que realmente funcionam! Este app filtra automaticamente anúncios com defeito, peças e sucata, mostrando apenas itens **funcionais e testados**.

---

## 🚀 Como rodar localmente

### Perfil de ambiente (recomendado)

Escolha um perfil e copie para `.env`:

```bash
# desenvolvimento (sem custo)
copy .env.dev.example .env

# produção resiliente
copy .env.prod.example .env
```

Depois ajuste as chaves no `.env` (ex: `SERPAPI_KEY`, `ZENROWS_API_KEY`, `PROXY_URLS`).

### 1. Instale o Node.js (se ainda não tem)

Baixe e instale a versão LTS (recomendada) em: **https://nodejs.org/**

Para verificar se já está instalado, abra o terminal e digite:
```bash
node -v
npm -v
```
Se aparecerem números de versão (ex: `v20.x.x`), está tudo certo!

### 2. Baixe o projeto

Se você recebeu o projeto como pasta, basta abrir o terminal nela.

Se clonou do Git:
```bash
git clone <url-do-repositório>
cd mercadolivre-search
```

### 3. Instale as dependências

```bash
npm install
```
Isso vai criar uma pasta `node_modules/` com as bibliotecas necessárias.

### 4. Rode o servidor

**Modo desenvolvimento** (reinicia automático ao editar):
```bash
npm run dev
```

**Modo produção**:
```bash
npm start
```

### 5. Acesse no navegador

Abra: **http://localhost:3000**

---

## 📁 Estrutura do projeto

```
mercadolivre-search/
├── server.js          ← Backend (Express + API do Mercado Livre)
├── package.json       ← Dependências e scripts
├── README.md          ← Este arquivo
└── public/
    ├── index.html     ← Interface principal
    ├── style.css      ← Estilos visuais
    └── script.js      ← Lógica do frontend
```

---

## 🔍 Como funciona

1. Você digita o produto (ex: "iPhone 12")
2. O frontend envia para o backend: `/api/search?q=iPhone+12`
3. O backend consulta a API pública do Mercado Livre (apenas usados)
4. Aplica filtro inteligente:
   - ❌ **Exclui** anúncios com: "defeito", "quebrado", "peças", "sucata", "não liga", etc.
   - ✅ **Prioriza** anúncios com: "funcionando", "testado", "perfeito estado", etc.
   - 💰 **Verifica preço**: eletrônicos abaixo de R$50 são filtrados (provavelmente peças)
5. Retorna os produtos filtrados, ordenados por qualidade

---

## 🟠 Busca na OLX

A OLX não possui API pública e bloqueia scraping. Por isso, o app gera um link otimizado de busca no Google:

```
https://www.google.com/search?q=site:olx.com.br+brasil+"produto"+funcionando+sem+defeito
```

---

## ☁️ Deploy gratuito

### Opção 1: Render (recomendado)

1. Crie uma conta em **https://render.com**
2. Clique em "New +" → "Web Service"
3. Conecte seu repositório GitHub
4. Configure:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Plano**: Free
5. Clique em "Create Web Service"
6. Aguarde o deploy (2-3 minutos)

### Opção 2: Vercel

1. Crie conta em **https://vercel.com**
2. Instale a CLI: `npm i -g vercel`
3. Na pasta do projeto, rode: `vercel`
4. Siga as instruções na tela
5. Crie um arquivo `vercel.json` na raiz:

```json
{
  "version": 2,
  "builds": [
    { "src": "server.js", "use": "@vercel/node" }
  ],
  "routes": [
    { "src": "/api/(.*)", "dest": "server.js" },
    { "src": "/(.*)", "dest": "public/$1" }
  ]
}
```

---

## 🛠️ Tecnologias

- **Frontend**: HTML + CSS + JavaScript (Vanilla)
- **Backend**: Node.js + Express
- **API**: Mercado Livre (pública, sem autenticação)
- **CORS**: Habilitado via middleware

---

## 📝 Licença

MIT — Use como quiser!
