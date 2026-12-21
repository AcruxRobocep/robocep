# ROBOCEP — catálogo e gestão local

## Conteúdo

- `index.html` abre o catálogo público.
- `admin.html` abre o painel local de gestão.
- `supabase.sql` cria as tabelas de recursos e solicitações no esquema `robocep`.
- `catalogo-inicial.sql` insere os 104 recursos originais.
- Os arquivos JavaScript, CSS e a imagem são usados pelas páginas.

## Banco de dados

No editor SQL do Supabase, execute `supabase.sql` e depois `catalogo-inicial.sql`. Os arquivos criam e preenchem as tabelas. Nenhum deles foi executado em um projeto Supabase nesta entrega.

## Uso local

1. Abra `index.html`, escolha recursos e adicione-os ao rascunho.
2. Informe nome, equipe e e-mail para baixar o arquivo JSON da solicitação. Compartilhe esse arquivo com a gestão pelo meio escolhido pela equipe.
3. Abra `admin.html`. Na aba Solicitações, importe o JSON e aceite ou recuse os pedidos.
4. Na aba Recursos, cadastre ou exclua itens. Na aba Arquivos, baixe `catalog.js` para substituir o catálogo publicado e `robocep-dados.sql` para atualizar os dados no banco.
5. Baixe uma cópia de trabalho para guardar o estado da gestão. Os dados locais dependem do armazenamento do navegador utilizado.

O SQL exportado atualiza os registros do painel e exclui os recursos marcados como excluídos localmente. Ele não busca alterações feitas diretamente no banco.

## Publicação

Publique juntos `index.html`, `style.css`, `app.js`, `catalog.js` e `logo.webp` como site estático no Cloudflare Pages. Mantenha os arquivos de gestão e SQL no pacote de trabalho.

## Limites desta versão

O painel e a troca de solicitações funcionam localmente por arquivos. Não há sincronização automática com o Supabase, envio direto de pedidos, contas de usuários, login ou permissões administrativas. O banco contém as tabelas de dados, sem um aplicativo conectado a elas.
