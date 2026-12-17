import unittest
import numpy as np
from backtest import signals,simulate,STEP,ts,metrics
def market():
    t=np.arange(ts(2024),ts(2025),STEP)
    o=100+np.sin(np.arange(len(t))/100)
    return t,o,o+1,o-1,o,np.cumsum(np.where(np.arange(len(t))%32==0,0.01,0))
class Check(unittest.TestCase):
    def test_daily(self):
        m=market()
        idx,_=signals(m,96)
        self.assertEqual(m[0][idx[0]],ts(2024)+86400000)
    def test_no_future(self):
        m=market()
        _,old=signals(m,4)
        m[4][400:]+=500
        _,new=signals(m,4)
        for k in old: np.testing.assert_array_equal(old[k][:100],new[k][:100])
    def test_ledger(self):
        m=market()
        idx=np.arange(1,100)
        for side in [-1,1]:
            d=simulate(m,idx,idx*0+side,32,ts(2024),ts(2025))
            self.assertTrue((d.entry.iloc[1:].values>=d.exit.iloc[:-1].values).all())
            self.assertAlmostEqual(d.funding.iloc[0],50*side*0.01/m[1][1])
            self.assertAlmostEqual(d.net.sum(),(d.gross-d.cost-d.funding).sum())
            self.assertAlmostEqual(metrics(d)['double_cost_pct'],(d.net-d.cost).sum()/10)
if __name__=='__main__': unittest.main()
