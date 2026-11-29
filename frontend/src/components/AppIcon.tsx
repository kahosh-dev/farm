import type { ImgHTMLAttributes } from 'react';

export type IconName =
  | 'chicken' | 'chick' | 'cow' | 'calf' | 'eggs' | 'milk' | 'feed'
  | 'money-in' | 'money-out' | 'wallet' | 'profit-loss' | 'vaccine'
  | 'mortality' | 'survivors' | 'analytics' | 'ai-assistant' | 'users' | 'customers';

type AppIconProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'> & {
  name: IconName;
  label: string;
};

/** Farm illustrations are image assets with a required, human-readable alternative label. */
export function AppIcon({ name, label, ...props }: AppIconProps) {
  return <img src={`/icons/${name}.svg`} alt={label} loading="lazy" decoding="async" {...props} />;
}
