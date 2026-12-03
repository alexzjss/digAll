export const metadata = { title: "Política de Privacidade · digAll" };

export default function Privacidade() {
  return (
    <main className="page">
      <header className="page-top"><h1>Privacidade</h1></header>
      <p className="lede">Atualizada em dezembro de 2026. Aqui está, sem rodeios, o que o digAll guarda e para quê.</p>

      <h2>O que coletamos</h2>
      <p className="lede">Ao entrar com Google, recebemos seu nome, e-mail e foto de perfil. Não pedimos acesso a nenhum outro dado da sua conta Google (e-mails, contatos, Drive etc.). Também guardamos o que você escreve no perfil (sobre você, o que evitar, temas, notas) e suas interações com o feed: curtidas, descartes, cliques e o tempo de cada card na tela.</p>

      <h2>Spotify (opcional)</h2>
      <p className="lede">O digest traz algumas músicas por dia. Se você conectar sua conta do Spotify no perfil, pedimos só duas permissões: ler seus artistas e faixas mais ouvidos (para sugerir músicas do seu gosto) e criar e alimentar uma playlist privada “digAll” com as músicas que você curtir. Guardamos o seu nome de exibição no Spotify e um token de acesso renovável, que só o nosso servidor lê; não guardamos seu histórico de reprodução. Você pode desconectar no perfil a qualquer momento (o que apaga o token) e revogar o acesso em spotify.com/account/apps. O player de música é o do próprio Spotify: ele só é carregado quando você toca na capa.</p>

      <h2>Para que usamos</h2>
      <p className="lede">Apenas para montar o seu digest diário e ajustar as recomendações. Não vendemos nem compartilhamos seus dados com terceiros para publicidade.</p>

      <h2>Onde ficam</h2>
      <p className="lede">Em um banco de dados no Supabase, com regras de acesso que permitem que cada pessoa veja somente os próprios dados. O app é servido pela Vercel. Os dados do seu perfil são processados no nosso pipeline para gerar as recomendações.</p>

      <h2>Seus direitos</h2>
      <p className="lede">Você pode editar seu perfil a qualquer momento, sair da conta e pedir a exclusão completa dos seus dados. Para isso, fale com o responsável pelo app pelo e-mail de contato informado na tela de consentimento do Google.</p>
    </main>
  );
}
