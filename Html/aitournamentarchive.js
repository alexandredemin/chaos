// One game at a time: no queue of trace blobs or retained historical traces.
class AITournamentArchive
{
	constructor(directory){this.directory=directory;this.root=null;this.traces=null;this.name=null;}

	async open()
	{
		if(this.traces)return;
		this.name??='chaos-tournament-'+new Date().toISOString().replaceAll(':','-')+'-'+crypto.randomUUID();
		this.root??=await this.directory.getDirectoryHandle(this.name,{create:true});
		this.traces=await this.root.getDirectoryHandle('traces',{create:true});
	}

	static async write(directory,name,data)
	{
		const file=await directory.getFileHandle(name,{create:true}),writer=await file.createWritable();
		try{await writer.write(data);await writer.close();}
		catch(error){try{await writer.abort();}catch(_){}throw error;}
	}

	async saveTrace(row,blob)
	{
		await this.open();
		const name='game_'+String(row.number).padStart(3,'0')+(row.pairId!=null?'_pair_'+String(row.pairId).padStart(3,'0')+'_leg_'+row.leg:'')+'.json';
		await AITournamentArchive.write(this.traces,name,blob);
		return 'traces/'+name;
	}

	async saveReport(report,csv)
	{
		await this.open();
		await AITournamentArchive.write(this.root,'summary.json',new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
		await AITournamentArchive.write(this.root,'summary.csv',new Blob([csv],{type:'text/csv;charset=utf-8'}));
	}
}
