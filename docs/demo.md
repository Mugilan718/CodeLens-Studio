# Three-minute walkthrough

For the automatic tracing demo, open Projects → Parcel desk → Live trace → Open Automatic. Click Receive. Inspect the JSX handler, HTTP client and Express route. See [automatic tracing](automatic.md) to connect a different app.

1. Run npm run demo and open http://127.0.0.1:4710. Select Field Supply B. Click Shop and checkout in Architecture. The inspector shows the JSX event binding and the source lines. Dashed links indicate possible requests only.
2. Choose Live trace. Recording starts enabled for new snapshots. If previously paused, choose each version and start it. Open A, add a notebook, then inspect saveCart and the HTTP count in Studio. Select Latest to follow new interactions after inspecting a span.
3. Click Checkout fixed basket on [A](http://127.0.0.1:4711) and [B](http://127.0.0.1:4712). The basket always contains one ₹1,000 item regardless of cart state. A adds 18% tax. B discounts by 10% before tax. Calculations round to integer rupees for this fixed example. No money changes hands.
4. In Compare select the two checkout sessions. The route's reported total should move from ₹1,180 to ₹1,062. Select the added discount function and inspect its lines. Timing differences are single observations. Both versions use the same frontend and independent server state. Each snapshot excludes the other price directory.
5. Reload Studio, open Compare and select the saved pair. This is a recorded run. Under Projects switch to Counter and follow advance into math.js. To analyze a different project use the CLI in README.

If the collector is unavailable, restart it with the same data directory. Events lost while offline are not replayed. Repeat the action. If ports are occupied choose a different LENS_PORT and use the printed URLs.

