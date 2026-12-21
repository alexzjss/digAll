export const metadata = { title: "Política de Privacidade · digAll" };

export default function Privacidade() {
  return (
    <main className="page">
      <header className="page-top"><h1>Privacidade</h1></header>
      <p className="lede">Atualizada em dezembro de 2026. Aqui está, sem rodeios, o que o digAll guarda e para quê.</p>

      <h2>O que coletamos</h2>
      <p className="lede">Ao entrar com Google, recebemos seu nome, e-mail e foto de perfil. Não pedimos acesso a nenhum outro dado da sua conta Google (e-mails, contatos, Drive etc.). Também guardamos o que você escreve no perfil (sobre você, o que evitar, temas, notas) e suas interações com o feed: curtidas, descartes, cliques e o tempo de cada card na tela.</p>

      <h2>Músicas e Spotify</h2>
      <p className="lede">O digest traz algumas músicas por dia. Elas vêm do catálogo do Spotify, sem que você precise ter conta ou conectar nada: não pedimos acesso à sua conta do Spotify. O player é o do próprio Spotify e só é carregado quando você toca na capa; a partir daí, o Spotify trata os dados da sua reprodução conforme a política dele.</p>
      <h2>O que outras pessoas veem</h2>
      <p className="lede">O digAll tem perfis com um @usuário, criado a partir do seu nome (nunca do e-mail). Contas criadas a partir de dezembro de 2026 começam com o perfil público; quem já usava o app antes escolheu no aviso “Agora o digAll tem perfis” e, até responder, ficou privado. Você muda isso a qualquer momento em Perfil → Perfil social.</p>
      <p className="lede">Num perfil <strong>público</strong>, quem usa o digAll pode ver: seu nome, foto e @, os digs que você fixou (com a nota que escreveu), os que curtiu, os que abriu no original, seus temas de interesse, quantas pessoas você segue e te seguem e uma porcentagem de afinidade calculada entre os seus gostos e os dela. Suas curtidas também podem aparecer, para quem te segue, como “curtido por quem você segue” e influenciar levemente a ordem do feed dessas pessoas.</p>
      <p className="lede"><strong>Nunca</strong> ficam visíveis: seu e-mail, o que você marcou como “não quero ver”, o que você descartou, o tempo de cada card na tela e os itens que só passaram pelo feed. Num perfil <strong>privado</strong>, ninguém te encontra na busca nem vê nada disso; os digs enviados diretamente a você por quem você segue continuam chegando. Quem você bloqueia deixa de te seguir, não vê seu perfil e não pode te enviar digs.</p>

      <h2>Para que usamos</h2>
      <p className="lede">Para montar o seu digest diário, ajustar as recomendações e, na parte social, mostrar o que está descrito acima. Não vendemos nem compartilhamos seus dados com terceiros para publicidade.</p>

      <h2>Onde ficam</h2>
      <p className="lede">Em um banco de dados no Supabase, com regras de acesso no próprio banco: cada pessoa vê os próprios dados e, de outras pessoas, apenas o que os perfis públicos mostram (respeitando bloqueios). O app é servido pela Vercel. Os dados do seu perfil são processados no nosso pipeline para gerar as recomendações.</p>

      <h2>Seus direitos</h2>
      <p className="lede">Você pode editar seu perfil a qualquer momento, sair da conta e pedir a exclusão completa dos seus dados. Para isso, fale com o responsável pelo app pelo e-mail de contato informado na tela de consentimento do Google.</p>
    </main>
  );
}
