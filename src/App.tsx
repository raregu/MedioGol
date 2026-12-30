import { useEffect, useState } from 'react';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Search } from './pages/Search';
import { ChampionshipDetail } from './pages/ChampionshipDetail';
import { MyTeams } from './pages/MyTeams';
import { Messages } from './pages/Messages';
import { Admin } from './pages/Admin';
import Teams from './pages/Teams';
import { PlayerProfile } from './pages/PlayerProfile';
import { LiveMatches } from './pages/LiveMatches';
import { PlayerCredentialPage } from './pages/PlayerCredential';
import { ValidatePlayer } from './pages/ValidatePlayer';
import { Leagues } from './pages/Leagues';
import { LeagueDetail } from './pages/LeagueDetail';
import { MatchSheets } from './pages/MatchSheets';
import { MatchSheetUpload } from './pages/MatchSheetUpload';
import { Payments } from './pages/Payments';
import { Treasury } from './pages/Treasury';
import { Organize } from './pages/Organize';
import { Plans } from './pages/Plans';
import { Welcome } from './pages/Welcome';
import { ChooseLeague } from './pages/ChooseLeague';
import { ForgotPassword } from './pages/ForgotPassword';
import { ResetPassword } from './pages/ResetPassword';
import { ConfirmEmail } from './pages/ConfirmEmail';
import { PlayGroups } from './pages/PlayGroups';
import { PlayGroup } from './pages/PlayGroup';
import { Callup } from './pages/Callup';

function App() {
  const [currentPath, setCurrentPath] = useState(window.location.pathname);

  useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(window.location.pathname);
    };

    window.addEventListener('popstate', handleLocationChange);

    const originalPushState = window.history.pushState;
    window.history.pushState = function(...args) {
      originalPushState.apply(window.history, args);
      handleLocationChange();
    };

    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.history.pushState = originalPushState;
    };
  }, []);

  if (currentPath === '/login') return <Login />;
  if (currentPath === '/register') return <Register />;
  if (currentPath === '/recuperar') return <ForgotPassword />;
  if (currentPath === '/restablecer') return <ResetPassword />;
  if (currentPath === '/confirmar') return <ConfirmEmail />;
  if (currentPath === '/search') return <Search />;
  if (currentPath.startsWith('/championship/')) return <ChampionshipDetail />;
  if (currentPath === '/leagues') return <Leagues />;
  if (currentPath.startsWith('/league/')) return <LeagueDetail />;
  if (currentPath.startsWith('/player/')) return <PlayerProfile />;
  if (currentPath === '/my-teams') return <MyTeams />;
  if (currentPath === '/grupos') return <PlayGroups />;
  if (currentPath.startsWith('/grupos/') || currentPath.startsWith('/g/')) return <PlayGroup key={currentPath} />;
  if (currentPath.startsWith('/c/')) return <Callup key={currentPath} />;
  if (currentPath === '/messages') return <Messages />;
  if (currentPath === '/admin') return <Admin />;
  if (currentPath === '/live-matches') return <LiveMatches />;
  if (currentPath === '/teams') return <Teams />;
  if (currentPath === '/credential') return <PlayerCredentialPage />;
  if (currentPath.startsWith('/validate')) return <ValidatePlayer />;
  if (currentPath === '/papeletas') return <MatchSheets />;
  if (currentPath.startsWith('/papeleta/')) return <MatchSheetUpload />;
  if (currentPath === '/pagos') return <Payments />;
  if (currentPath === '/tesoreria') return <Treasury />;
  if (currentPath === '/organizar') return <Organize />;
  if (currentPath === '/planes') return <Plans />;
  if (currentPath === '/bienvenida') return <Welcome />;
  if (currentPath === '/elegir-liga') return <ChooseLeague />;

  return <Home />;
}

export default App;
