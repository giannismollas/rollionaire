import { motion } from 'motion/react';
import { Logo } from '../components';

export function BootScreen() {
  return (
    <motion.div className="screen boot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="boot-inner">
        <Logo size="xl" />
        <div className="boot-bar">
          <span />
        </div>
      </div>
    </motion.div>
  );
}
