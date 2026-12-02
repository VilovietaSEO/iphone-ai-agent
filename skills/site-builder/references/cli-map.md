# Command-line map

These are the programs people most often use to build and ship sites. Each row says what it is for, how it is installed, how it signs in and how to check it is signed in. Program options change between versions, so before you use a command you have not run on this Mac, read the program's own help first; help and version commands never need permission. A program not listed here works the same way: read its help, then use it.

| Program | What it is for | Install | Sign in | Check |
|---|---|---|---|---|
| git | Version control for every project | Comes with Apple's developer tools | Uses the gh sign-in for GitHub | git --version |
| gh | GitHub: repositories, Pages, Actions | brew install gh | gh auth login --web | gh auth status |
| vercel | Vercel previews and production; builds Next.js on its side | npm install -g vercel | vercel login | vercel whoami |
| netlify | Netlify deploys | npm install -g netlify-cli | netlify login | netlify api getCurrentUser |
| wrangler | Cloudflare Pages and Workers | npm install -g wrangler | wrangler login (not verified on this Mac) | wrangler whoami |
| firebase | Firebase Hosting | npm install -g firebase-tools | firebase login --no-localhost (not verified on this Mac) | firebase projects:list |
| aws | Amazon S3, CloudFront, Amplify | brew install awscli | aws configure sso, then aws sso login (not verified on this Mac) | aws sts get-caller-identity |
| az | Azure Storage sites and Static Web Apps | brew install azure-cli | az login --use-device-code (not verified on this Mac) | az account show |
| gcloud | Google Cloud Storage and Cloud Run | brew install --cask gcloud-cli | gcloud auth login --no-launch-browser (not verified on this Mac) | gcloud auth list |
| flyctl | Fly.io apps | brew install flyctl | fly auth login | fly auth whoami |
| railway | Railway apps | npm install -g @railway/cli | railway login --browserless (not verified on this Mac) | railway whoami |
| supabase | Supabase projects and databases | brew install supabase/tap/supabase | supabase login (not verified on this Mac) | supabase projects list |
| neonctl | Neon Postgres | npm install -g neonctl | neonctl auth | neonctl me |
| heroku | Heroku apps | brew install heroku/brew/heroku | heroku login (not verified on this Mac) | heroku auth:whoami |
| surge | Quick static hosting | npm install -g surge | surge login (not verified on this Mac) | surge whoami |
| doctl | DigitalOcean | brew install doctl | doctl auth init, which needs a token made on DigitalOcean's site (not verified on this Mac) | doctl account get |
| b2 | Backblaze B2 storage | brew install b2-tools | b2 account authorize, which needs a key made on Backblaze's site (not verified on this Mac) | b2 account get |
| stripe | Stripe test payments and webhooks | brew install stripe/stripe-cli/stripe | stripe login | stripe config --list |
| npm, npx, pnpm, bun | Installing packages and building a site on this Mac | Come with Node, or brew install pnpm, brew install bun | None | npm --version |
| ffmpeg, magick, cwebp | Converting video and images | brew install ffmpeg imagemagick webp | None | ffmpeg -version |
| jq, curl, rsync, zip | Reading JSON, fetching, copying, packing | Already on the Mac, or brew install jq | None | jq --version |

Two programs in this list sign in with a token or key the owner makes on that service's website. Tell the owner where to make it. They can run that one sign-in on the Mac themselves, or text you the token: save it with `credential_save` under the name the program reads from its environment, which its help gives, and pass that name in `credentials` on `site_command`. A token never goes in a command's arguments or in a file.

Building on this Mac with npm, pnpm or bun runs other people's code. Vercel and Netlify build a site on their side when you deploy, so prefer that unless the owner wants local builds.
