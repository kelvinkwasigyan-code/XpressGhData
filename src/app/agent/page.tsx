import type { Metadata } from 'next';
import { AgentAuthClient } from '@/components/AgentAuthClient';

export const metadata: Metadata = {
  title: 'Become an Agent | Sign In or Register | XpressDataGH',
  description:
    'Sign in or register as an XpressDataGH reseller agent for wholesale bundle rates and instant store tools.',
};

export default function AgentPage() {
  return <AgentAuthClient />;
}