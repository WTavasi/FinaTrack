//
//  GoalsViewController.swift
//  FinaTrack
//
//  Created by Wyclef Tavasi on 17/06/2025.
//

import UIKit

class GoalsViewController: UIViewController, UITableViewDataSource, UITableViewDelegate {

    @IBOutlet weak var tableView: UITableView!

    override func viewDidLoad() {
        super.viewDidLoad()

        tableView.delegate = self
        tableView.dataSource = self

        navigationItem.rightBarButtonItem = UIBarButtonItem(barButtonSystemItem: .add, target: self, action: #selector(addGoalTapped))
    }

    @objc func addGoalTapped() {
        let storyboard = UIStoryboard(name: "Main", bundle: nil)
        if let addGoalVC = storyboard.instantiateViewController(withIdentifier: "AddGoalViewController") as? AddGoalViewController {
            addGoalVC.delegate = self
            navigationController?.pushViewController(addGoalVC, animated: true)
        }
    }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        return GoalDataManager.shared.goals.count
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {

        let cell = tableView.dequeueReusableCell(withIdentifier: "GoalCell", for: indexPath)
        let goal = GoalDataManager.shared.goals[indexPath.row]
        cell.textLabel?.text = goal.title
        return cell
    }


    func tableView(_ tableView: UITableView, commit editingStyle: UITableViewCell.EditingStyle, forRowAt indexPath: IndexPath) {
        if editingStyle == .delete {
            GoalDataManager.shared.goals.remove(at: indexPath.row)
            tableView.deleteRows(at: [indexPath], with: .automatic)
        }
    }
}


extension GoalsViewController: AddGoalViewControllerDelegate {
    func didAddGoal() {
        tableView.reloadData()
    }
}
