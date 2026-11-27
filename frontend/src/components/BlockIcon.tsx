import {
  Archive,
  Bell,
  CheckSquare,
  Clock,
  Container,
  Cpu,
  Flag,
  FlaskConical,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  KeyRound,
  Package,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  UserCheck,
} from 'lucide-react';

export function BlockIcon({ name, size = 15 }: { name: string; size?: number }) {
  switch (name) {
    case 'Play':
      return <Play size={size} />;
    case 'GitCommitHorizontal':
      return <GitCommitHorizontal size={size} />;
    case 'Clock':
      return <Clock size={size} />;
    case 'GitBranch':
      return <GitBranch size={size} />;
    case 'GitFork':
      return <GitFork size={size} />;
    case 'Cpu':
      return <Cpu size={size} />;
    case 'SlidersHorizontal':
      return <SlidersHorizontal size={size} />;
    case 'KeyRound':
      return <KeyRound size={size} />;
    case 'CheckSquare':
      return <CheckSquare size={size} />;
    case 'Package':
      return <Package size={size} />;
    case 'Sparkles':
      return <Sparkles size={size} />;
    case 'FlaskConical':
      return <FlaskConical size={size} />;
    case 'ShieldCheck':
      return <ShieldCheck size={size} />;
    case 'Container':
      return <Container size={size} />;
    case 'Terminal':
      return <Terminal size={size} />;
    case 'UserCheck':
      return <UserCheck size={size} />;
    case 'Archive':
      return <Archive size={size} />;
    case 'Bell':
      return <Bell size={size} />;
    case 'Flag':
      return <Flag size={size} />;
    default:
      return <Terminal size={size} />;
  }
}
